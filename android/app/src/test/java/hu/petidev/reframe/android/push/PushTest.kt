package hu.petidev.reframe.android.push

import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.PushAddress
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.ServerStore
import hu.petidev.reframe.android.web.Answer
import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

private const val NTFY = "io.heckel.ntfy"

class PushTest {
    @get:Rule
    val folder = TemporaryFolder()

    private lateinit var file: File
    private lateinit var store: ServerStore
    private lateinit var push: Push
    private lateinit var nas: Server
    private lateinit var pc: Server

    private val key = "B" + "k".repeat(86)
    private val otherKey = "B" + "o".repeat(86)

    /** Remembers what it was asked and answers nothing by itself. */
    private val ways = object : Ways {
        var there = listOf(Way(Way.GOOGLE, null), Way(NTFY, "ntfy"))
        var last: String? = null
        val asked = mutableListOf<String>()

        override fun all() = there

        override fun used() = last

        override fun register(way: String, id: String, publicKey: String) {
            last = way
            asked.add("+ $way $id ${publicKey[1]}")
        }

        override fun unregister(id: String) {
            asked.add("- $id")
        }

        fun taken(): List<String> = asked.toList().also { asked.clear() }
    }

    private val phone = object : PushPhone {
        override val name = "Redmi 12"
        var now = 0L
        val tasks = mutableListOf<Pair<Long, () -> Unit>>()
        val changed = mutableListOf<String>()
        val shown = mutableListOf<String>()
        var front: String? = null

        override fun later(millis: Long, task: () -> Unit) {
            tasks.add(now + millis to task)
        }

        override fun changed(id: String) {
            changed.add(id)
        }

        override fun isShowing(id: String) = id == front

        override fun notify(server: Server, message: PushMessage, named: Boolean) {
            shown.add("${server.name} ${message.title} $named")
        }

        fun pass(millis: Long) {
            now += millis
            val due = tasks.filter { it.first <= now }
            tasks.removeAll(due)
            due.forEach { it.second() }
        }
    }

    @Before
    fun start() {
        file = File(folder.root, "servers.json")
        store = ServerStore(file)
        nas = store.add("NAS", Origin.parse("https://nas")!!, null)
        pc = store.add("PC", Origin.parse("http://pc")!!, null)
        push = Push(store, ways, phone)
    }

    private fun address(name: String) = PushAddress("https://push/$name", "p-$name", "a-$name")

    private class Reply {
        var json: JSONObject? = null
        val answer = Answer(1) {
            check(json == null)
            json = JSONObject(it)
        }
        val error: Any? get() = json?.opt("error")
        val endpoint: String? get() = json?.optJSONObject("registration")?.getString("endpoint")
    }

    private fun reply(ask: (Answer) -> Unit) = Reply().also { ask(it.answer) }

    /** The user says yes to another way, and [error] is the answer to Android's question. */
    private fun turnOn(server: Server = nas, way: Any? = Way.GOOGLE, publicKey: Any? = key, error: String? = null) =
        reply { push.turnOn(server.id, publicKey, way, it, { _, done -> done(null) }) { done -> done(error) } }

    private fun state(server: Server = nas): Reply = reply { push.state(server.id, it) }

    private fun isOn(server: Server = nas) = state(server).json!!.getBoolean("on")

    /** The id that a server gives this phone. */
    private fun device(server: Server) = if (server.id == nas.id) "0123456789abcdef" else "fedcba9876543210"

    private fun registered(server: Server = nas, device: Any? = device(server)) =
        reply { push.registered(server.id, device, it) }

    private fun arrive(server: Server, name: String) = push.onAddress(server.id, address(name), false)

    /** Turns the notifications of [server] on, to the end. */
    private fun on(server: Server, name: String, way: String = Way.GOOGLE) {
        val asked = turnOn(server, way)
        arrive(server, name)
        assertEquals("https://push/$name", asked.endpoint)
        assertTrue(registered(server).json!!.getBoolean("ok"))
        assertTrue(isOn(server))
        ways.asked.clear()
        phone.changed.clear()
    }

    @Test
    fun theSwitchIsOnOnceTheServerHasTheAddress() {
        val before = state().json!!
        assertFalse(before.getBoolean("on"))
        val offered = before.getJSONArray("ways")
        assertEquals("""{"id":"google"}""", sorted(offered.getJSONObject(0)))
        assertEquals("""{"id":"$NTFY","name":"ntfy"}""", sorted(offered.getJSONObject(1)))
        assertEquals(2, offered.length())
        for (field in listOf("device", "publicKey", "way", "registration")) assertTrue(field, before.isNull(field))

        val asked = turnOn()
        assertEquals(listOf("+ google ${nas.id} k"), ways.taken())
        assertNull(asked.json)
        assertFalse(isOn())
        arrive(nas, "one")
        val registration = asked.json!!.getJSONObject("registration")
        assertEquals("""{"auth":"a-one","endpoint":"https://push/one","name":"Redmi 12","p256dh":"p-one"}""", sorted(registration))
        assertTrue(asked.json!!.isNull("device"))
        // A page that ended before the server had it finds it at the next start.
        assertFalse(isOn())
        assertEquals("https://push/one", state().endpoint)

        registered()
        val after = state().json!!
        assertTrue(after.getBoolean("on"))
        assertEquals(device(nas), after.get("device"))
        assertEquals(key, after.get("publicKey"))
        assertEquals("google", after.get("way"))
        assertTrue(after.isNull("registration"))
        assertEquals(emptyList<String>(), phone.changed)
        // Nothing of it is left to the end of the app.
        push = Push(ServerStore(file), ways, phone)
        assertTrue(isOn())
    }

    private fun sorted(json: JSONObject) =
        json.keys().asSequence().sorted().joinToString(",", "{", "}") { name -> "\"$name\":\"${json.get(name)}\"" }

    @Test
    fun whatCannotBeTurnedOnSaysWhy() {
        assertEquals("no_service", turnOn(way = "org.gone").error)
        for (bad in listOf(null, 7, "", "short", key + "k", key.dropLast(1) + "/")) {
            assertEquals("$bad", "failed", turnOn(publicKey = bad).error)
        }
        assertEquals("failed", turnOn(way = null).error)
        assertEquals("permission_denied", turnOn(error = "permission_denied").error)
        assertEquals("permission_blocked", turnOn(error = "permission_blocked").error)
        assertEquals(emptyList<String>(), ways.asked)
        ways.there = emptyList()
        assertEquals("no_service", turnOn().error)

        ways.there = listOf(Way(Way.GOOGLE, null))
        val first = turnOn()
        assertEquals("busy", turnOn().error)
        assertEquals("busy", turnOn(pc).error)
        arrive(nas, "one")
        assertEquals("https://push/one", first.endpoint)
    }

    @Test
    fun blockedIsToldFromClosedWithoutAnAnswer() {
        assertEquals("closed", "permission_denied", push.noteRefusal(false))
        assertEquals("refused once", "permission_denied", push.noteRefusal(true))
        push = Push(ServerStore(file), ways, phone)
        assertEquals("refused twice", "permission_blocked", push.noteRefusal(false))
        // Turned on in the settings, and off again there: Android asks once more.
        store = ServerStore(file)
        push = Push(store, ways, phone)
        turnOn()
        assertFalse(store.refused())
        assertEquals("permission_denied", push.noteRefusal(false))
        assertEquals("permission_denied", push.noteRefusal(true))
        assertEquals("permission_blocked", push.noteRefusal(false))
    }

    @Test
    fun anAppThatSaysNothingIsNamedAfter15SecondsAndGoogleFailsAfter60() {
        val app = turnOn(way = NTFY)
        phone.pass(14_999)
        assertNull(app.json)
        phone.pass(1)
        assertEquals("no_answer", app.error)
        assertEquals(listOf("+ $NTFY ${nas.id} k", "- ${nas.id}"), ways.taken())

        val google = turnOn()
        phone.pass(59_999)
        assertNull(google.json)
        phone.pass(1)
        assertEquals("failed", google.error)

        val refused = turnOn()
        push.onFailed(nas.id)
        assertEquals("failed", refused.error)
    }

    @Test
    fun aLateAnswerLeavesNothingBehind() {
        turnOn(way = NTFY)
        phone.pass(15_000)
        ways.asked.clear()
        arrive(nas, "late")
        assertEquals(listOf("- ${nas.id}"), ways.taken())
        assertNull(store.push(nas.id))
        assertTrue(state().json!!.isNull("way"))
        // The time of an earlier try does not end the next one.
        val first = turnOn(way = NTFY)
        push.onFailed(nas.id)
        assertEquals("failed", first.error)
        phone.pass(10_000)
        val second = turnOn(way = NTFY)
        phone.pass(5_000)
        assertNull(second.json)
        arrive(nas, "one")
        assertEquals("https://push/one", second.endpoint)
    }

    @Test
    fun aFailedTryKeepsTheAddressThatWorks() {
        on(nas, "one")
        val again = turnOn()
        phone.pass(60_000)
        assertEquals("failed", again.error)
        assertEquals(listOf("+ google ${nas.id} k"), ways.taken())
        assertTrue(isOn())
        assertNull(state().endpoint)
    }

    @Test
    fun anotherWayGivesEveryServerANewAddress() {
        on(nas, "one")
        on(pc, "two")
        val asked = turnOn(way = NTFY)
        // Google's addresses are gone from here on.
        assertFalse(isOn(pc))
        arrive(nas, "n1")
        assertEquals("https://push/n1", asked.endpoint)
        assertEquals(device(nas), asked.json!!.get("device"))
        registered()
        assertEquals(listOf("+ $NTFY ${nas.id} k", "+ $NTFY ${pc.id} k"), ways.taken())
        assertTrue("on its way", isOn(pc))
        assertNull(state(pc).endpoint)
        arrive(pc, "n2")
        assertEquals(listOf(pc.id), phone.changed)
        assertEquals("https://push/n2", state(pc).endpoint)
        assertTrue(isOn(pc))
        registered(pc)
        assertNull(state(pc).endpoint)
        assertEquals(NTFY, state().json!!.get("way"))
    }

    @Test
    fun anotherWayForTheOtherServersNeedsTheUsersYesBeforeAnythingElse() {
        on(nas, "one")
        on(pc, "two")
        val before = file.readText()
        val asked = mutableListOf<String>()
        var confirmed: ((String?) -> Unit)? = null
        var permitted: ((String?) -> Unit)? = null
        fun change() = reply {
            push.turnOn(
                pc.id, key, NTFY, it,
                { way, done ->
                    asked.add("way ${way.name}")
                    confirmed = done
                },
            ) { done ->
                asked.add("permission")
                permitted = done
            }
        }

        val refused = change()
        assertEquals(listOf("way ntfy"), asked)
        assertEquals("busy", turnOn().error)
        assertNull(refused.json)
        confirmed!!("cancelled")
        assertEquals("cancelled", refused.error)

        // The page goes away under the question: a late yes counts for nothing.
        val left = change()
        push.closed(pc.id)
        confirmed!!(null)
        assertNull(left.json)
        assertEquals(listOf("way ntfy", "way ntfy"), asked)
        assertEquals(emptyList<String>(), ways.asked)
        assertEquals(before, file.readText())
        assertTrue(isOn(nas) && isOn(pc))

        asked.clear()
        val changed = change()
        confirmed!!(null)
        assertEquals(listOf("way ntfy", "permission"), asked)
        assertEquals("google", store.way())
        permitted!!(null)
        arrive(pc, "n2")
        assertEquals("https://push/n2", changed.endpoint)
        assertEquals(NTFY, store.way())
    }

    @Test
    fun nobodyIsAskedAboutAWayThatChangesNoOtherServer() {
        fun change(server: Server, way: String) = reply {
            push.turnOn(server.id, key, way, it, { _, _ -> error("asked") }) { done -> done(null) }
        }
        change(nas, Way.GOOGLE)
        arrive(nas, "one")
        registered(nas)
        change(nas, NTFY)
        arrive(nas, "two")
        registered(nas)
        change(pc, NTFY)
        arrive(pc, "three")
        assertTrue(isOn(nas))
    }

    @Test
    fun aWayThatDoesNotAnswerBringsBackTheOneBefore() {
        on(nas, "one")
        on(pc, "two")
        val asked = turnOn(way = NTFY)
        phone.pass(15_000)
        assertEquals("no_answer", asked.error)
        assertEquals(listOf("+ $NTFY ${nas.id} k", "+ google ${nas.id} k", "+ google ${pc.id} k"), ways.taken())
        assertEquals("google", state().json!!.get("way"))
        assertTrue(isOn())
        arrive(nas, "three")
        assertEquals("https://push/three", state().endpoint)
        assertEquals(device(nas), state().json!!.get("device"))
        // An address that does not come: the phone gets nothing, and the switch says so.
        phone.changed.clear()
        phone.pass(60_000)
        assertEquals(listOf(pc.id), phone.changed)
        assertFalse(isOn(pc))
        // The next page of that server tries it again, once.
        ways.asked.clear()
        push.opened(pc.id)
        push.opened(pc.id)
        assertEquals(listOf("+ google ${pc.id} k"), ways.taken())
        assertTrue(isOn(pc))
    }

    @Test
    fun anotherKeyOfTheServerEndsTheOldAddress() {
        on(nas, "one")
        val asked = turnOn(publicKey = otherKey)
        assertEquals(listOf("- ${nas.id}", "+ google ${nas.id} o"), ways.taken())
        assertFalse(isOn())
        arrive(nas, "two")
        assertEquals(device(nas), asked.json!!.get("device"))
        assertEquals(otherKey, state().json!!.get("publicKey"))
    }

    @Test
    fun anAddressThatChangesInTheBackgroundIsSentByTheNextPage() {
        on(nas, "one")
        arrive(nas, "one")
        assertEquals(emptyList<String>(), phone.changed)
        assertNull(state().endpoint)
        arrive(nas, "two")
        assertEquals(listOf(nas.id), phone.changed)
        assertTrue(isOn())
        assertEquals("https://push/two", state().endpoint)
        // Changed once more while the page was sending it: the server has the one before.
        arrive(nas, "three")
        registered()
        assertEquals("https://push/three", state().endpoint)
        registered()
        assertNull(state().endpoint)
    }

    @Test
    fun aWayThatIsGoneTurnsTheSwitchOff() {
        on(nas, "one", NTFY)
        push.onUnregistered(nas.id)
        assertEquals(listOf(nas.id), phone.changed)
        assertFalse(isOn())
        assertEquals(device(nas), state().json!!.get("device"))

        on(nas, "two", NTFY)
        ways.there = listOf(Way(Way.GOOGLE, null))
        assertFalse(isOn())
        assertNull(state().endpoint)
        push.opened(nas.id)
        assertEquals(emptyList<String>(), ways.asked)
    }

    @Test
    fun aPageThatStartsRegistersAgainOnce() {
        push.opened(nas.id)
        assertEquals(emptyList<String>(), ways.asked)
        on(nas, "one")
        push.opened(nas.id)
        push.opened(nas.id)
        assertEquals(listOf("+ google ${nas.id} k"), ways.taken())
        // Without an answer, what works stays.
        push.onFailed(nas.id)
        phone.pass(60_000)
        assertTrue(isOn())
    }

    @Test
    fun registrationsThatAnAppHandedOverFollowIt() {
        on(nas, "one", NTFY)
        ways.there += Way("org.sunup", "Sunup")
        ways.last = "org.sunup"
        push.onAddress(nas.id, address("short"), true)
        assertEquals(NTFY, state().json!!.get("way"))
        arrive(nas, "two")
        assertEquals("org.sunup", state().json!!.get("way"))
        assertTrue(isOn())
        assertEquals("https://push/two", state().endpoint)
    }

    @Test
    fun offEndsTheRegistrationAlsoWhileItIsMade() {
        assertTrue(reply { push.turnOff(nas.id, it) }.json!!.getBoolean("ok"))
        on(nas, "one")
        assertTrue(reply { push.turnOff(nas.id, it) }.json!!.getBoolean("ok"))
        assertEquals(listOf("- ${nas.id}"), ways.taken())
        assertFalse(isOn())
        assertTrue(state().json!!.isNull("device"))
        assertEquals("failed", registered().error)

        turnOn()
        arrive(nas, "two")
        for (bad in listOf(null, 7, "", "0123456789ABCDEF", "0123456789abcde", "0123456789abcdef0", "0123456789abcdef\n")) {
            assertEquals("$bad", "failed", registered(device = bad).error)
        }
        assertFalse(isOn())
        push.forget(nas.id)

        val asked = turnOn()
        push.forget(nas.id)
        assertEquals("failed", asked.error)
        ways.asked.clear()
        arrive(nas, "late")
        assertEquals(listOf("- ${nas.id}"), ways.taken())
        assertNull(store.push(nas.id))
        assertEquals("not busy", null, turnOn().error)
    }

    @Test
    fun aQuestionWhosePageIsGoneRegistersNothing() {
        var done: ((String?) -> Unit)? = null
        val asked = reply { push.turnOn(nas.id, key, Way.GOOGLE, it, { _, _ -> error("asked") }) { answer -> done = answer } }
        push.closed(pc.id)
        assertEquals("busy", turnOn(pc).error)
        push.closed(nas.id)
        done!!(null)
        assertEquals(emptyList<String>(), ways.asked)
        assertNull(asked.json)
    }

    @Test
    fun anAddressWhosePageIsGoneWaitsForTheNextOne() {
        val asked = turnOn()
        push.closed(nas.id)
        arrive(nas, "one")
        assertNull(asked.json)
        assertEquals(listOf(nas.id), phone.changed)
        assertEquals("https://push/one", state().endpoint)
    }

    private fun message(title: String = "Job done", more: String = "") =
        """{"v":1,"title":"$title","message":"a.mkv","level":"success","job_id":"j","at":1800000000$more}""".toByteArray()

    @Test
    fun aMessageIsShownForAServerWhoseSwitchIsOn() {
        on(nas, "one")
        push.onMessage(nas.id, message(), true)
        push.onMessage(nas.id, message(), false)
        push.onMessage(nas.id, "not JSON".toByteArray(), true)
        assertEquals(listOf("NAS Job done true"), phone.shown)
        phone.shown.clear()

        phone.front = nas.id
        push.onMessage(nas.id, message(), true)
        assertEquals(emptyList<String>(), phone.shown)
        // The page in front says nothing of a test.
        push.onMessage(nas.id, """{"v":1,"title":"Test","message":"","level":"info","job_id":null}""".toByteArray(), true)
        assertEquals(listOf("NAS Test true"), phone.shown)
        phone.shown.clear()
        phone.front = pc.id
        store.remove(pc.id)
        push.onMessage(nas.id, message(), true)
        assertEquals(listOf("NAS Job done false"), phone.shown)
        assertEquals(emptyList<String>(), ways.asked)
    }

    @Test
    fun aMessageForAServerThatIsGoneOrOffEndsItsAddress() {
        push.onMessage(nas.id, message(), true)
        push.onMessage("gone", message(), true)
        assertEquals(listOf("- ${nas.id}", "- gone"), ways.taken())
        assertEquals(emptyList<String>(), phone.shown)
        turnOn()
        ways.asked.clear()
        push.onMessage(nas.id, message(), true)
        assertEquals(emptyList<String>(), ways.taken())
    }
}
