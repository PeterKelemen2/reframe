package hu.petidev.reframe.android.push

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Notification
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.notification.StatusBarNotification
import android.view.accessibility.AccessibilityNodeInfo
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import hu.petidev.reframe.android.MainActivity
import hu.petidev.reframe.android.Shown
import hu.petidev.reframe.android.servers.PushAddress
import hu.petidev.reframe.android.servers.PushEntry
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.web.WebScreenTest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters

private const val CONNECTOR = "org.unifiedpush.android.connector"

/**
 * The notifications with the real library, and with [OtherApp] as the way. In this order: only a new
 * install has never been asked for the permission, and to take it back ends the app.
 */
@RunWith(AndroidJUnit4::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class PushOnDeviceTest : WebScreenTest() {
    private val other = instrumentation.context.packageName
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val turnOn = "{ publicKey: 'B' + 'k'.repeat(86), way: '$other' }"

    @Before
    fun startAnew() {
        manager.cancelAll()
        tellOther(OtherApp.MODE) { putExtra("silent", false) }
    }

    @After
    fun clear() {
        manager.cancelAll()
        Shown.shell("cmd statusbar collapse")
    }

    private fun allow() {
        if (Build.VERSION.SDK_INT >= 33) Shown.shell("pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS")
    }

    /** What the other app answers. */
    private fun tellOther(action: String, extras: Intent.() -> Unit = {}): String? {
        val done = CountDownLatch(1)
        var data: String? = null
        val intent = OtherApp.toldTo(instrumentation.context, action).apply(extras)
        val answer = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                data = resultData
                done.countDown()
            }
        }
        context.sendOrderedBroadcast(intent, null, answer, null, 0, null, null)
        check(done.await(30, TimeUnit.SECONDS)) { "the other app does not answer" }
        return data
    }

    private fun otherSends(intent: Intent) {
        tellOther(OtherApp.SEND) { putExtra("intent", intent) }
    }

    private fun toLibrary(what: String, token: String) =
        Intent("$CONNECTOR.$what").setPackage(context.packageName).putExtra("token", token)

    private fun address(server: Server): PushAddress = book.store.push(server.id)!!.address!!

    /** The secret that the library and the way share. */
    private fun token(server: Server) = address(server).endpoint.substringAfterLast('/')

    private fun sealed(server: Server, title: String, job: String?, text: String = "Movie.mkv"): ByteArray {
        val message = JSONObject().put("v", 1).put("title", title).put("message", text).put("level", "info")
            .put("job_id", job ?: JSONObject.NULL).put("at", System.currentTimeMillis() / 1000)
        return seal(address(server), message.toString().toByteArray())
    }

    private fun message(server: Server, title: String, job: String? = null, text: String = "Movie.mkv") =
        toLibrary("MESSAGE", token(server)).putExtra("bytesMessage", sealed(server, title, job, text))

    private fun shown(): List<StatusBarNotification> =
        manager.activeNotifications.filter { it.tag != null && it.notification.flags and Notification.FLAG_GROUP_SUMMARY == 0 }

    private fun titles() = shown().map { it.notification.extras.getString("android.title") }

    private fun awaitShown(title: String): StatusBarNotification = Shown.await({ "$title is not there: ${titles()}" }) {
        shown().find { it.notification.extras.getString("android.title") == title }
    }

    /** The group of a server goes with its last message. */
    private fun awaitNone() {
        Shown.await({ "still there: ${manager.activeNotifications.map { it.tag }}" }) {
            if (manager.activeNotifications.none { it.tag != null }) true else null
        }
    }

    /** Android's own search by text does not find them. */
    private fun withTitle(node: AccessibilityNodeInfo, title: String): AccessibilityNodeInfo? =
        if (node.isVisibleToUser && node.text?.startsWith(title) == true) {
            node
        } else {
            (0 until node.childCount).firstNotNullOfOrNull { at -> node.getChild(at)?.let { withTitle(it, title) } }
        }

    /** A finger on a notification. */
    private fun tapNotification(title: String) {
        val automation = instrumentation.uiAutomation
        val before = automation.serviceInfo.flags
        fun look(with: Int) {
            automation.serviceInfo = automation.serviceInfo.apply { flags = with }
        }
        // Not in the window in front in every version of Android, and not meant for a screen reader.
        look(
            before or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS or
                AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS,
        )
        try {
            val find = {
                automation.windows.mapNotNull { it.root }.filter { it.packageName == "com.android.systemui" }
                    .firstNotNullOfOrNull { withTitle(it, title) }
            }
            Shown.await("$title is not among the notifications") {
                // A list that is still closing does not open again.
                find() ?: null.also {
                    Shown.shell("cmd statusbar expand-notifications")
                    Thread.sleep(500)
                }
            }
            // The list moves while it opens.
            Thread.sleep(1_000)
            Shown.tap(Shown.await("$title is gone") { find() })
        } finally {
            look(before)
        }
    }

    /** Puts the list of servers over the page. */
    private fun coverPage() {
        context.startActivity(MainActivity.listIntent(context).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Shown.await("the page stays in front") {
            val ids = book.store.servers().map { it.id }
            if (onMain { context.screens.none { ids.any(it::isShowing) } }) true else null
        }
    }

    private fun reframe() = reframe("/" to bridged(), "/queue" to bridged())

    /** An open page whose server sends messages through the other app. */
    private fun showWithPush(): Server {
        allow()
        val server = show(reframe())
        awaitRun("\"bridged\"", "document.title")
        ask("pushState")
        assertTrue(ask("pushOn", turnOn).getBoolean("ok"))
        assertTrue(ask("pushRegistered", "{ device: '00000000000000d1' }").getBoolean("ok"))
        return server
    }

    private fun press(vararg buttons: String) {
        val button = Shown.await("no button of ${buttons.toList()}") {
            buttons.firstNotNullOfOrNull { Shown.find("com.android.permissioncontroller:id/permission_${it}_button") }
        }
        check(button.performAction(AccessibilityNodeInfo.ACTION_CLICK))
    }

    /** Asks the app to turn the notifications on and does [answer] to Android's question. */
    private fun askAndAnswer(answer: () -> Unit): JSONObject {
        run("window.answer = null; ask('pushOn', $turnOn).then((a) => { window.answer = a }); 1")
        answer()
        return JSONObject(Shown.await("no answer to pushOn") { run("window.answer")!!.takeIf { it != "null" } })
    }

    @Test
    fun aPermissionIsAskedForByTheSwitchAndNamedWhenItIsBlocked() {
        assumeTrue("Android asks from version 13 on", Build.VERSION.SDK_INT >= 33)
        assumeTrue("the permission is there already", !manager.areNotificationsEnabled())
        show(reframe())
        awaitRun("\"bridged\"", "document.title")
        assertFalse(ask("pushState").getBoolean("on"))
        val deny = arrayOf("deny", "deny_and_dont_ask_again")
        scenario.moveToState(Lifecycle.State.CREATED)
        assertEquals("failed", ask("pushOn", turnOn).get("error"))
        scenario.moveToState(Lifecycle.State.RESUMED)
        // Closed without an answer: Android asks again.
        val dismissed = askAndAnswer {
            Shown.await("com.android.permissioncontroller:id/permission_allow_button")
            Shown.back()
        }
        assertEquals("permission_denied", dismissed.get("error"))
        assertEquals("permission_denied", askAndAnswer { press(*deny) }.get("error"))
        assertEquals("permission_blocked", askAndAnswer { press(*deny) }.get("error"))
        assertEquals("permission_blocked", askAndAnswer {}.get("error"))
        // Allowed in the settings.
        allow()
        assertTrue(ask("pushOn", turnOn).getBoolean("ok"))
    }

    @Test
    fun messagesOfTheWayAreShownAndATapOpensTheQueueInTheOpenPage() {
        val server = showWithPush()
        run("window.mark = 'kept'; 1")
        // The page in front shows them itself, but it hears nothing of a test.
        otherSends(message(server, "Seen in the page"))
        otherSends(message(server, "Test", text = ""))
        awaitShown("Test")
        assertEquals(listOf("Test"), titles())
        manager.cancelAll()

        val second = save(reframe(), certificate)
        coverPage()
        otherSends(message(server, "Job done", "j1"))
        otherSends(message(server, "Job failed", "j2"))
        otherSends(message(server, "Queue finished"))
        val first = awaitShown("Job done").notification.extras
        assertEquals("Movie.mkv", first.getString("android.text"))
        assertEquals("NAS", first.getString("android.subText"))
        awaitShown("Queue finished")
        // The same job once more, and with one server there is no name.
        onMain { book.remove(second.id) }
        otherSends(message(server, "Job done again", "j2"))
        assertEquals(null, awaitShown("Job done again").notification.extras.getString("android.subText"))
        assertEquals(setOf("Job done", "Job done again", "Queue finished"), titles().toSet())

        // Together they are one, which leads to the same place.
        tapNotification("Job done")
        awaitRun("[\"open/queue\"]", "notices")
        assertEquals("\"kept\"", run("window.mark"))
        awaitNone()
        coverPage()
        otherSends(message(server, "Alone"))
        awaitShown("Alone")
        tapNotification("Alone")
        awaitRun("2", "notices.length")
        awaitNone()
    }

    @Test
    fun ofTwoServersATapOpensTheRightOne() {
        val first = showWithPush()
        val site = reframe()
        val second = save(site, certificate)
        // The first server's page goes, the second's is in front.
        context.startActivity(MainActivity.openIntent(context, second.id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Shown.await("the second page does not come") { if ("/" in site.requests) true else null }
        awaitRun("\"bridged\"", "document.title")
        ask("pushState")
        assertTrue(ask("pushOn", turnOn).getBoolean("ok"))
        ask("pushRegistered", "{ device: '00000000000000d2' }")

        otherSends(message(first, "Of the first"))
        awaitShown("Of the first")
        coverPage()
        otherSends(message(second, "Of the second"))
        awaitShown("Of the second")
        tapNotification("Of the first")
        awaitRun("\"${first.origin}/queue\"", "location.href")
        assertFalse("/queue" in site.requests)

        // What is left of a removed server goes with it, at its way too.
        val token = token(second)
        onMain { book.remove(second.id) }
        awaitNone()
        Shown.await("the way does not know it") { if (token in tellOther(OtherApp.ENDED)!!) true else null }
    }

    @Test
    fun theWayAloneCanSendAndOnlyWhatIsEncrypted() {
        val server = showWithPush()
        coverPage()
        val forged = """{"v":1,"title":"Forged","message":"","job_id":null}""".toByteArray()
        val good = sealed(server, "Without a token", null)
        otherSends(toLibrary("MESSAGE", token(server)).putExtra("bytesMessage", forged))
        for (token in listOf("", server.id, "default")) {
            otherSends(toLibrary("MESSAGE", token).putExtra("bytesMessage", good))
            otherSends(toLibrary("NEW_ENDPOINT", token).putExtra("endpoint", "https://evil.test/"))
            otherSends(toLibrary("UNREGISTERED", token))
        }
        otherSends(Intent("$CONNECTOR.MESSAGE").setPackage(context.packageName))
        // As if from Google, whose permission it does not have.
        val google = "org.unifiedpush.android.embedded_fcm_distributor.impl.FirebaseReceiver"
        otherSends(
            Intent("com.google.android.c2dm.intent.RECEIVE").setComponent(ComponentName(context.packageName, google))
                .putExtra("subtype", "wp:${token(server)}").putExtra("rawData", good),
        )
        val before = address(server)
        otherSends(message(server, "Real"))
        awaitShown("Real")
        assertEquals(listOf("Real"), titles())
        assertEquals(before, address(server))
    }

    @Test
    fun theWayThatSaysNothingIsNamedAndNothingStays() {
        allow()
        tellOther(OtherApp.MODE) { putExtra("silent", true) }
        val server = show(reframe())
        awaitRun("\"bridged\"", "document.title")
        val ways = ask("pushState").getJSONArray("ways").toString()
        assertTrue(ways, """{"id":"$other","name":"Test ways"}""" in ways)
        assertEquals("no_answer", ask("pushOn", turnOn).get("error"))
        assertEquals(null, book.store.push(server.id))
        Shown.await("the way is not told") { if (tellOther(OtherApp.ENDED)!!.isNotEmpty()) true else null }
        assertFalse(ask("pushState").getBoolean("on"))
        assertTrue(ask("pushOff").getBoolean("ok"))
    }

    @Test
    fun anotherWayForEveryServerIsForTheUserToSay() {
        allow()
        val server = save(reframe(), certificate)
        val entry = PushEntry("0123456789abcdef", "B" + "k".repeat(86), true, PushAddress("https://push.test/a", "p", "a"))
        onMain {
            book.store.setWay("before")
            book.store.setPush(server.id, entry)
        }
        show(reframe())
        awaitRun("\"bridged\"", "document.title")
        fun unchanged() {
            Shown.awaitGone(Shown.YES)
            assertEquals("before", book.store.way())
            assertEquals(entry, book.store.push(server.id))
        }
        fun change() = run("window.answer = null; ask('pushOn', $turnOn).then((a) => { window.answer = a.error ?? 'on' }); 1")

        scenario.moveToState(Lifecycle.State.CREATED)
        assertEquals("failed", ask("pushOn", turnOn).get("error"))
        scenario.moveToState(Lifecycle.State.RESUMED)
        unchanged()

        change()
        Shown.await(Shown.YES)
        assertEquals("Send all notifications through Test ways?", Shown.await("android:id/alertTitle").text.toString())
        assertEquals("busy", ask("pushOn", turnOn).get("error"))
        // A page that takes it back and asks again gets no second question.
        assertTrue(ask("pushOff").getBoolean("ok"))
        assertEquals("busy", ask("pushOn", turnOn).get("error"))
        Shown.tapOutside(Shown.YES)
        Shown.await(Shown.YES)
        Shown.back()
        unchanged()

        tap("body")
        change()
        Shown.await(Shown.YES)
        Shown.back()
        awaitRun("\"cancelled\"", "window.answer")
        unchanged()
        // Not again by itself.
        assertEquals("cancelled", ask("pushOn", turnOn).get("error"))
        unchanged()

        tap("body")
        change()
        Shown.click(Shown.NO)
        awaitRun("\"cancelled\"", "window.answer")
        unchanged()

        tap("body")
        change()
        Shown.await(Shown.YES)
        run("location.replace('/queue'); 1")
        unchanged()
        awaitRun("\"/queue bridged\"", "location.pathname + ' ' + document.title")

        change()
        Shown.click(Shown.YES)
        awaitRun("\"on\"", "window.answer")
        assertEquals(other, book.store.way())
        assertTrue(book.store.push(server.id)?.address != entry.address)
    }

    @Test
    fun aTapThatWasMeantForThePageChangesNoWay() {
        val answers = CopyOnWriteArrayList<Boolean>()
        show(reframe())
        awaitRun("\"bridged\"", "document.title")
        onScreen { WayDialog(it, Way("google", null), 6_000) { yes -> answers.add(yes) } }
        assertFalse(Shown.await(Shown.YES).isEnabled)
        Shown.tap(Shown.YES)
        Thread.sleep(500)
        assertEquals(emptyList<Boolean>(), answers)
        Shown.click(Shown.YES)
        Shown.await({ "the answers are $answers" }) { if (answers == listOf(true)) true else null }
    }

    /** As after a night without a network. */
    @Test
    fun ofManyMessagesAtOnceTheNewestStayAndNoGroupIsLeftEmpty() {
        allow()
        val quiet = save(reframe(), certificate)
        val busy = save(reframe(), certificate)
        fun tell(server: Server, title: String) =
            onMain { context.notifications.show(server, PushMessage(title, "Movie.mkv", title, null), true) }
        tell(quiet, "Old")
        awaitShown("Old")
        for (number in 1..60) tell(busy, "Job $number")
        tell(busy, "Queue finished")
        awaitShown("Queue finished")
        Shown.await({ "still there: ${manager.activeNotifications.map { it.tag }}" }) {
            if (manager.activeNotifications.none { it.tag?.startsWith(quiet.id) == true }) true else null
        }
        assertTrue("${titles()}", titles().containsAll((60 downTo 57).map { "Job $it" }))
    }
}
