package br.unb.nofluxo.no_fluxo_app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMethodCodec
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

class MainActivity : FlutterActivity() {
    private var releaseVault: (() -> Unit)? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        releaseVault = installPortalVault(applicationContext, flutterEngine)
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        releaseVault?.invoke()
        releaseVault = null
        super.cleanUpFlutterEngine(flutterEngine)
    }
}

private val portalVaultLock = Any()
private val portalClaims = mutableMapOf<String, Any>()
private val slot = Regex("[a-f0-9]{64}")

fun installPortalVault(context: Context, engine: FlutterEngine): () -> Unit {
    val root = context.noBackupFilesDir
    val vault = PortalVault(root)
    val snapshots = PortalVault(root, "portal-snapshots", "nofluxo.portal.snapshots.v1")
    val owner = Any()
    val messenger = engine.dartExecutor.binaryMessenger
    val channel = MethodChannel(
        messenger, "br.unb.nofluxo/portal_integrations",
        StandardMethodCodec.INSTANCE, messenger.makeBackgroundTaskQueue(),
    )
    channel.setMethodCallHandler { call, result ->
        if (call.method == "beginTest" || call.method == "endTest") {
            result.success(null)
            return@setMethodCallHandler
        }
        val id = call.argument<String>("id")
        if (id == null || !slot.matches(id)) {
            result.error("invalid_slot", null, null)
            return@setMethodCallHandler
        }
        try {
            val answer = synchronized(portalVaultLock) {
                when (call.method) {
                    "has" -> vault.has(id)
                    "read" -> vault.read(id)
                    "save" -> vault.save(
                        id, requireNotNull(call.argument<String>("username")),
                        requireNotNull(call.argument<String>("password")),
                    )
                    "remove" -> vault.remove(id)
                    "readSnapshot" -> snapshots.readPayload(id)
                    "writeSnapshot" -> snapshots.savePayload(id, requireNotNull(call.argument<String>("payload")))
                    "removeSnapshot" -> snapshots.remove(id)
                    "claimRefresh" -> {
                        if (portalClaims.containsKey(id)) null
                        else vault.generation(id)?.also { portalClaims[id] = owner }
                    }
                    "releaseRefresh" -> {
                        if (portalClaims[id] === owner) portalClaims.remove(id)
                        Unit
                    }
                    "writeSnapshotIfCurrent" -> {
                        val credential = requireNotNull(call.argument<String>("credential"))
                        val claim = requireNotNull(call.argument<String>("claim"))
                        if (!slot.matches(credential) || portalClaims[credential] !== owner ||
                            vault.generation(credential) != claim) {
                            false
                        } else {
                            snapshots.savePayload(id, requireNotNull(call.argument<String>("payload")))
                            true
                        }
                    }
                    else -> NotImplemented
                }
            }
            if (answer === NotImplemented) result.notImplemented()
            else result.success(if (answer == Unit) null else answer)
        } catch (_: Exception) {
            result.error("local_storage", null, null)
        }
    }
    return {
        channel.setMethodCallHandler(null)
        synchronized(portalVaultLock) {
            portalClaims.entries.removeAll { it.value === owner }
        }
    }
}

private object NotImplemented

private class PortalVault(
    private val root: File,
    private val folder: String = "portal-credentials",
    private val alias: String = "nofluxo.portal.credentials.v1",
) {
    private val ivLength = 12

    private fun file(id: String) = AtomicFile(File(root, "$folder/$id"))

    private fun key(create: Boolean): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = keyStore.getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        check(create)
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    fun has(id: String): Boolean = file(id).baseFile.exists()

    fun generation(id: String): String? {
        if (!has(id)) return null
        val digest = MessageDigest.getInstance("SHA-256").digest(file(id).readFully())
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun read(id: String): Map<String, String>? {
        val decoded = JSONObject(readPayload(id) ?: return null)
        return mapOf(
            "username" to decoded.getString("username"),
            "password" to decoded.getString("password"),
        )
    }

    fun readPayload(id: String): String? {
        if (!has(id)) return null
        val payload = file(id).readFully()
        require(payload.size >= ivLength + 16)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, payload, 0, ivLength))
        cipher.updateAAD(id.toByteArray(Charsets.UTF_8))
        return cipher.doFinal(payload, ivLength, payload.size - ivLength).toString(Charsets.UTF_8)
    }

    fun save(id: String, username: String, password: String) {
        require(username.isNotEmpty() && password.isNotEmpty())
        val data = JSONObject().put("username", username).put("password", password)
        savePayload(id, data.toString())
    }

    fun savePayload(id: String, data: String) {
        require(data.isNotEmpty() && data.length <= 2000000)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(true))
        check(cipher.iv.size == ivLength)
        cipher.updateAAD(id.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(data.toByteArray(Charsets.UTF_8))
        val target = file(id)
        val output = target.startWrite()
        try {
            output.write(cipher.iv)
            output.write(encrypted)
            output.fd.sync()
            target.finishWrite(output)
        } catch (error: Exception) {
            target.failWrite(output)
            throw error
        }
        check(has(id))
    }

    fun remove(id: String) {
        file(id).delete()
        check(!has(id))
    }
}
