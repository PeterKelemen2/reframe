# Android app

The app shows the web app of your Reframe server on the whole screen. It needs a
[server](deployment.md): it can't connect to the desktop app, and encodes nothing on the phone. It
is for phones and tablets with Android 10 or newer.

## Install the app

1. On the phone, open the
   [latest release](https://github.com/PeterKelemen2/reframe/releases/latest) and download
   `Reframe_<version>_android.apk`.
2. Open the downloaded file.
3. The first time, Android does not let the browser install apps. In the **Install unknown apps**
   screen, allow your browser (or the file manager that opened the file), then go back and confirm
   the install.

The APK is not from Google Play, and Google has not verified its developer.

### From 2027: unverified developers

Google says that in 2027 all phones and tablets with Google's services will refuse apps from
unverified developers, also this one and its updates. Today only Brazil, Indonesia, Singapore and
Thailand have such a check, and it does not cover an APK that you download yourself. Where it
applies, allow these apps once before you install:

1. Turn on developer options: in **Settings → About phone**, tap **Build number** seven times. On
   some phones it is elsewhere, for example under **Software information**.
2. In **Settings → System → Developer options**, turn on **Allow apps from unverified developers**
   and follow the screen. You restart the phone and wait one day, once.
3. Keep it on indefinitely. If you choose seven days, later updates of the app fail until you turn
   it on again.
4. Install the APK as above. In the warning, tap **Install anyway**.

Phone makers can name these settings differently. From a computer, `adb install` over USB needs none
of this.

## Add a server

The first start shows **Add server**.

1. In **Address**, type what opens Reframe in a browser, such as `192.168.1.10:8765`. Without a
   port, the app uses the usual one of HTTPS (443) or HTTP (80).
2. Optionally, give it a name in **Name (optional)**.
3. Tap **Save**.

Without `http://` or `https://`, the app tries HTTPS, then HTTP. If only HTTP answers, it says that
the connection is not encrypted: tap **Save without encryption** to use it anyway. **Over HTTP,
others on the network can read what you send, also the password.** For HTTPS, see
[Reverse proxy](deployment.md#reverse-proxy).

A host name such as `nas.local` must be [allowed on the server](deployment.md#host-names).

## Accept a certificate

A certificate that the phone trusts needs no question, also one from a CA that you installed on the
phone. For another one, such as a self-signed one, the app asks **Is this your server?**

1. On the server, run this with the certificate file of the proxy, such as `certs/reframe.crt`:

   ```sh
   openssl x509 -noout -fingerprint -sha256 -in FILE
   ```

2. Compare the result with the **SHA-256 fingerprint** in the app. The pairs are the same; the app
   shows them in four lines.
3. If they match, tap **Accept**. If not, tap **Refuse**.

The app then accepts only this certificate for this server. **Warning: new certificate** means that
the server shows another one. Accept it only if you or the server's administrator changed it, and
the fingerprint matches: else another computer may be answering, and would get your password. After
**Refuse**, the server can't be used. To be asked again, open it from **Switch server**.

## Use the app

- To change the server, tap **More**, then **Switch server**. On a wide screen it is a button in the
  left bar. The sign-in screen has it too.
- A long press on the app's icon lists servers, and **Manage servers** opens the whole list. There,
  the menu of a server has **Edit** and **Remove**. After you remove the open server, *Back* opens the
  other one, or asks you to choose if there are several.
- *Back* closes the topmost dialog, then goes back in the page. On the first view it leaves the app
  and keeps the page.
- A download, such as an exported preset, opens Android's Save screen.
- Links to other sites open in your browser.

**Switch server**, notifications, saving files and closing a dialog with *Back* need Reframe 0.14.0
or newer on the server.

**Remove**, or another address for a server, makes the app forget its login, certificate and
notifications. **Remove** changes nothing on the server: with ntfy, also
[remove the phone there](settings.md#notifications-on-phones).

## Notifications

For each server, sign in and turn on **Settings → Notifications → Notifications on this phone**.
Allow notifications if Android asks. You then get messages also while the app is closed:

| Message | When |
|---|---|
| **Job done**, **Job failed** | **Job notifications** is on in **Settings → Notifications** |
| **Queue finished** | **When done** is **Notify**. Not after a single job that had its own message |

- A tap on a message opens that server's queue.
- No message shows while you use that server in the app.
- The phone keeps the newest 10.
- A message can be some minutes late. One that can't reach the phone for a day is lost.
- After **Force stop** in Android's settings, messages are lost until you open the app.

To check, tap **Send a test** under **Phones that get notifications**. If the switch says what is
wrong, see [Notifications on phones](settings.md#notifications-on-phones).

To stop them, turn the switch off, tap **Sign out**, **Remove** the phone in that list, or change
the server's password or token. A login that ends after 30 days does not stop them.

The server needs access to the internet, or to your ntfy server. Through an outgoing proxy it sends
nothing.

### Without Google services

Install a UnifiedPush app such as [ntfy](https://github.com/binwiederhier/ntfy) and open it once,
then turn the switch on. If ntfy uses your own ntfy server,
[allow it on the server](deployment.md#push-services).

If the phone has both, **Sent through** chooses between Google and ntfy, for every server in the
app. If other servers have notifications too, the app asks first.

### Battery settings

- Xiaomi (HyperOS): turn on the **Autostart** switch of ntfy. Without it, the phone does not start a
  closed ntfy, and the switch says that ntfy did not answer.
- With Google, a Xiaomi test phone needed no battery setting. A night asleep without the charger has
  not been tested.

## Update

The app does not update itself. Download the APK of a newer release and install it over the old one:
your servers stay. The version shows below the list of servers.

## The server cannot be reached

The app shows the server's name, the reason, **Try again** and **Servers**.

| The app says | Do this |
|---|---|
| **No answer from** … | Check that the server runs, and that the phone is in the same Wi-Fi or connected to your VPN. Android's **Private DNS** can skip the DNS server of your home network |
| **The server does not accept the name** … | [Allow the name](deployment.md#host-names) and restart the server |
| **The phone does not trust the certificate of** … | Tap **Try again** and [compare the fingerprint](#accept-a-certificate) |
| … **sends the phone on to** … | If that address is your server, use it. A proxy's login page on another host does not work in the app |
| **Android System WebView is too old** | The app needs version 119 or newer. Tap **Open the app store** and update it. Old Android 10 phones can need this |

## What the phone stores

- The names and addresses of your servers.
- For each server, the login, not the password, and the web app's own data.
- The fingerprints of accepted certificates.
- The registration for notifications.

Uninstalling the app deletes them. Android's cloud backup and the transfer to a new phone leave them
out.

Each notification goes through Google, or your UnifiedPush app's server. It sees when a message
comes and for which phone, but not its text, which is encrypted. The Reframe project gets nothing.

## A lost phone

The phone stays signed in: see [A lost phone](deployment.md#a-lost-phone).
