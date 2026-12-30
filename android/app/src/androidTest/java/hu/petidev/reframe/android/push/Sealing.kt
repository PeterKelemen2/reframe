package hu.petidev.reframe.android.push

import hu.petidev.reframe.android.servers.PushAddress
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** What a server sends to [to]: RFC 8291 without the library that reads it. */
fun seal(to: PushAddress, text: ByteArray): ByteArray {
    val own = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    val ownKey = own.public as ECPublicKey
    val ownPoint = byteArrayOf(4) + coordinate(ownKey.w.affineX) + coordinate(ownKey.w.affineY)
    val point = Base64.getUrlDecoder().decode(to.p256dh)
    val w = ECPoint(BigInteger(1, point.copyOfRange(1, 33)), BigInteger(1, point.copyOfRange(33, 65)))
    val theirs = KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(w, ownKey.params))
    val shared = KeyAgreement.getInstance("ECDH").apply {
        init(own.private)
        doPhase(theirs, true)
    }.generateSecret()
    val salt = ByteArray(16).also(SecureRandom()::nextBytes)
    val secret = derive(Base64.getUrlDecoder().decode(to.auth), shared, "WebPush: info\u0000".toByteArray() + point + ownPoint, 32)
    val key = derive(salt, secret, "Content-Encoding: aes128gcm\u0000".toByteArray(), 16)
    val nonce = derive(salt, secret, "Content-Encoding: nonce\u0000".toByteArray(), 12)
    val sealed = Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
    }.doFinal(text + 2)
    return salt + byteArrayOf(0, 0, 16, 0, 65) + ownPoint + sealed
}

private fun coordinate(number: BigInteger): ByteArray = number.toByteArray().takeLast(32).toByteArray().let { ByteArray(32 - it.size) + it }

private fun hmac(key: ByteArray, data: ByteArray): ByteArray =
    Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(key, "HmacSHA256")) }.doFinal(data)

private fun derive(salt: ByteArray, input: ByteArray, info: ByteArray, length: Int): ByteArray =
    hmac(hmac(salt, input), info + 1).copyOf(length)
