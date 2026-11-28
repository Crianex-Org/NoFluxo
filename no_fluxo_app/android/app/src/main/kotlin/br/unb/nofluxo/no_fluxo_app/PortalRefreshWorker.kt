package br.unb.nofluxo.no_fluxo_app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.concurrent.futures.CallbackToFutureAdapter
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.ListenableWorker
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import io.flutter.FlutterInjector
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.embedding.engine.dart.DartExecutor
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.TimeUnit

/** Receives the Play Services protected broadcast. Visible pushes stay with FlutterFire. */
class PortalRefreshReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != "com.google.android.c2dm.intent.RECEIVE" ||
            intent.getStringExtra("type") != "portal_refresh" ||
            intent.getStringExtra("v") != "1" ||
            intent.getStringExtra("gcm.n.e") == "1" ||
            intent.getStringExtra("gcm.notification.e") == "1") return
        val requestedAt = intent.getStringExtra("requested_at") ?: return
        if (requestedAt.length > 40) return
        enqueue(context, requestedAt)
    }

    companion object {
        fun enqueue(context: Context, requestedAt: String) {
            val work = OneTimeWorkRequestBuilder<PortalRefreshWorker>()
                .setInputData(workDataOf("requested_at" to requestedAt))
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                "nofluxo-portal-refresh", ExistingWorkPolicy.KEEP, work,
            )
        }
    }
}

class PortalRefreshWorker(context: Context, parameters: WorkerParameters) :
    ListenableWorker(context, parameters) {
    private val main = Handler(Looper.getMainLooper())
    private var engine: FlutterEngine? = null
    private var releaseVault: (() -> Unit)? = null

    override fun startWork() = CallbackToFutureAdapter.getFuture<Result> { completion ->
        val deadline = Runnable {
            completion.set(Result.failure())
            stopEngine()
        }
        main.postDelayed(deadline, TimeUnit.MINUTES.toMillis(4))
        completion.addCancellationListener(
            { main.removeCallbacks(deadline); stopEngine() }, { main.post(it) },
        )
        try {
            val runtime = FlutterEngine(applicationContext)
            engine = runtime
            releaseVault = installPortalVault(applicationContext, runtime)
            MethodChannel(runtime.dartExecutor.binaryMessenger, "br.unb.nofluxo/portal_work")
                .setMethodCallHandler { call, result ->
                    when (call.method) {
                        "signal" -> result.success(mapOf(
                            "type" to "portal_refresh",
                            "v" to "1",
                            "requested_at" to inputData.getString("requested_at"),
                        ))
                        "finished" -> {
                            val success = call.arguments == true
                            result.success(null)
                            main.removeCallbacks(deadline)
                            completion.set(if (success) Result.success() else Result.failure())
                            main.post { stopEngine() }
                        }
                        else -> result.notImplemented()
                    }
                }
            val bundle = FlutterInjector.instance().flutterLoader().findAppBundlePath()
            runtime.dartExecutor.executeDartEntrypoint(DartExecutor.DartEntrypoint(bundle, "portalWorkerMain"))
        } catch (_: Exception) {
            main.removeCallbacks(deadline)
            stopEngine()
            completion.set(Result.failure())
        }
        "NoFluxo academic portal refresh"
    }

    private fun stopEngine() {
        releaseVault?.invoke()
        releaseVault = null
        engine?.destroy()
        engine = null
    }
}
