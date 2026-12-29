package hu.petidev.reframe.android.push;

import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * A UnifiedPush app in a process and with a user of its own, which also sends what a test tells it.
 * In Java: the libraries of the app, also Kotlin's, are not in this process.
 */
public class OtherApp extends BroadcastReceiver {
    /** Answers no registration while the extra `silent` is true. */
    public static final String MODE = "hu.petidev.reframe.android.test.MODE";

    /** Sends the broadcast in the extra `intent`. */
    static final String SEND = "hu.petidev.reframe.android.test.SEND";

    /** Gives the tokens that were unregistered. */
    static final String ENDED = "hu.petidev.reframe.android.test.ENDED";

    /** Something to tell it, from the app's process. Android sends nothing else to an app that was never started. */
    public static Intent toldTo(Context context, String action) {
        return new Intent(action)
            .setComponent(new ComponentName(context.getPackageName(), OtherApp.class.getName()))
            .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES | Intent.FLAG_RECEIVER_FOREGROUND);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context context, Intent intent) {
        SharedPreferences saved = context.getSharedPreferences("other", Context.MODE_PRIVATE);
        String token = intent.getStringExtra("token");
        switch (String.valueOf(intent.getAction())) {
            case MODE:
                saved.edit().clear().putBoolean("silent", intent.getBooleanExtra("silent", false)).commit();
                break;
            case SEND:
                context.sendBroadcast((Intent) intent.getParcelableExtra("intent"));
                break;
            case ENDED:
                setResultData(saved.getString("ended", ""));
                break;
            case "org.unifiedpush.android.distributor.REGISTER":
                if (saved.getBoolean("silent", false)) break;
                context.sendBroadcast(new Intent("org.unifiedpush.android.connector.NEW_ENDPOINT")
                    .setPackage("hu.petidev.reframe.android")
                    .putExtra("token", token)
                    .putExtra("endpoint", "https://push.test/" + token));
                break;
            case "org.unifiedpush.android.distributor.UNREGISTER":
                saved.edit().putString("ended", saved.getString("ended", "") + token + " ").commit();
                break;
            default:
                break;
        }
    }
}
