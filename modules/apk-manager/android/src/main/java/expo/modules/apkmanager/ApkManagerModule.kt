package expo.modules.apkmanager

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

private const val ACTION_STATUS = "expo.modules.apkmanager.INSTALL_STATUS"
private const val EXTRA_PACKAGE = "packageName"

class ApkManagerModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val pending = ConcurrentHashMap<Int, Promise>()
  private val confirmations = ConcurrentHashMap<String, Intent>()
  private var receiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("ApkManager")

    OnCreate {
      receiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) = onInstallStatus(intent)
      }
      ContextCompat.registerReceiver(
        context, receiver, IntentFilter(ACTION_STATUS), ContextCompat.RECEIVER_NOT_EXPORTED
      )
    }

    OnDestroy {
      receiver?.let { runCatching { context.unregisterReceiver(it) } }
    }

    AsyncFunction("getDeviceInfo") {
      mapOf("sdkInt" to Build.VERSION.SDK_INT, "abis" to Build.SUPPORTED_ABIS.toList())
    }

    AsyncFunction("readSignedJar") { uri: String, entry: String ->
      val (content, fingerprint) = IndexTools.readSignedJar(toFile(uri), entry)
      mapOf("content" to content, "fingerprint" to fingerprint)
    }

    AsyncFunction("splitIndex") { uri: String, outDir: String, sha256: String ->
      IndexTools.splitIndex(toFile(uri), toFile(outDir), sha256).map { Uri.fromFile(File(it)).toString() }
    }

    AsyncFunction("getInstalledApps") { includeSystem: Boolean ->
      val pm = context.packageManager
      pm.getInstalledPackages(0)
        .filter { it.packageName != context.packageName }
        .filter { includeSystem || !isSystem(it) || pm.getLaunchIntentForPackage(it.packageName) != null }
        .mapNotNull { runCatching { describe(it.packageName) }.getOrNull() }
    }

    AsyncFunction("getInstalledApp") { packageName: String ->
      runCatching { describe(packageName) }.getOrNull()
    }

    AsyncFunction("inspectApk") { uri: String ->
      val file = toFile(uri)
      val info = context.packageManager.getPackageArchiveInfo(file.absolutePath, signatureFlags() or PackageManager.GET_PERMISSIONS)
        ?: throw IllegalArgumentException("The file is not a valid APK")
      mapOf(
        "packageName" to info.packageName,
        "versionName" to (info.versionName ?: ""),
        "versionCode" to versionCode(info),
        "signers" to signers(info).ifEmpty { legacyArchiveSigners(file) },
        "permissions" to (info.requestedPermissions?.toList() ?: emptyList<String>()),
        "sha256" to IndexTools.sha256(file)
      )
    }

    AsyncFunction("canInstall") {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()
    }

    AsyncFunction("openInstallPermission") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        open(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
      }
    }

    AsyncFunction("install") { uri: String, packageName: String, promise: Promise ->
      try {
        install(toFile(uri), packageName, promise)
      } catch (e: Exception) {
        promise.reject("ERR_INSTALL", e.message ?: "Installation failed", e)
      }
    }

    // Shows the system confirmation again if the user left the app before answering it.
    AsyncFunction("resumeInstall") { packageName: String ->
      confirmations[packageName]?.let { open(Intent(it)); true } ?: false
    }

    AsyncFunction("uninstall") { packageName: String ->
      open(Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName")))
    }

    AsyncFunction("launch") { packageName: String ->
      val intent = context.packageManager.getLaunchIntentForPackage(packageName)
      if (intent != null) open(intent)
      intent != null
    }

    AsyncFunction("openAppInfo") { packageName: String ->
      open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
    }
  }

  private fun toFile(uri: String) = File(if (uri.startsWith("file:")) Uri.parse(uri).path!! else uri)

  private fun open(intent: Intent) {
    val activity = appContext.currentActivity
    if (activity != null) activity.startActivity(intent)
    else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  private fun install(file: File, packageName: String, promise: Promise) {
    val installer = context.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(packageName)
      setSize(file.length())
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) setInstallReason(PackageManager.INSTALL_REASON_USER)
      // Lets Android 12+ update apps we installed without prompting again.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        setPackageSource(PackageInstaller.PACKAGE_SOURCE_STORE)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) setRequestUpdateOwnership(true)
    }
    val sessionId = installer.createSession(params)
    try {
      installer.openSession(sessionId).use { session ->
        file.inputStream().use { input ->
          session.openWrite("base.apk", 0, file.length()).use { output ->
            input.copyTo(output)
            session.fsync(output)
          }
        }
        val callback = Intent(ACTION_STATUS).setPackage(context.packageName).putExtra(EXTRA_PACKAGE, packageName)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
          (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
        pending[sessionId] = promise
        session.commit(PendingIntent.getBroadcast(context, sessionId, callback, flags).intentSender)
      }
    } catch (e: Exception) {
      pending.remove(sessionId)
      runCatching { installer.abandonSession(sessionId) }
      throw e
    }
  }

  private fun onInstallStatus(intent: Intent) {
    val sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
    val packageName = intent.getStringExtra(EXTRA_PACKAGE) ?: return
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)

    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      @Suppress("DEPRECATION")
      val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
      confirmations[packageName] = confirm
      // Android may block this while we are in the background; resumeInstall retries it.
      runCatching { open(Intent(confirm)) }
      return
    }

    confirmations.remove(packageName)
    val promise = pending.remove(sessionId) ?: return
    if (status == PackageInstaller.STATUS_SUCCESS) {
      promise.resolve(true)
      return
    }
    val reason = when (status) {
      PackageInstaller.STATUS_FAILURE_ABORTED -> "Installation cancelled"
      PackageInstaller.STATUS_FAILURE_CONFLICT -> "Conflicts with the installed app (different signature?). Uninstall it first."
      PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "Not compatible with this device"
      PackageInstaller.STATUS_FAILURE_STORAGE -> "Not enough storage"
      PackageInstaller.STATUS_FAILURE_BLOCKED -> "Blocked by the system"
      PackageInstaller.STATUS_FAILURE_INVALID -> "Invalid APK"
      else -> intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Installation failed"
    }
    promise.reject("ERR_INSTALL", reason, null)
  }

  private fun isSystem(info: PackageInfo) =
    info.applicationInfo!!.flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM != 0

  private fun signatureFlags() =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES
    else @Suppress("DEPRECATION") PackageManager.GET_SIGNATURES

  private fun signers(info: PackageInfo): List<String> {
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.signingInfo?.let { if (it.hasMultipleSigners()) it.apkContentsSigners else it.signingCertificateHistory }
    } else {
      @Suppress("DEPRECATION") info.signatures
    }
    return signatures?.map { IndexTools.hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }
      ?: emptyList()
  }

  // Some Android versions leave signingInfo empty for APK files that are not installed.
  @Suppress("DEPRECATION")
  private fun legacyArchiveSigners(file: File): List<String> =
    context.packageManager.getPackageArchiveInfo(file.absolutePath, PackageManager.GET_SIGNATURES)
      ?.signatures
      ?.map { IndexTools.hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }
      ?: emptyList()

  private fun versionCode(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode
    else @Suppress("DEPRECATION") info.versionCode.toLong()

  private fun describe(packageName: String): Map<String, Any?> {
    val pm = context.packageManager
    val info = pm.getPackageInfo(packageName, signatureFlags() or PackageManager.GET_PERMISSIONS)
    val app = info.applicationInfo!!
    var installer: String? = null
    var updateOwner: String? = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val source = pm.getInstallSourceInfo(packageName)
      installer = source.installingPackageName
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) updateOwner = source.updateOwnerPackageName
    } else {
      @Suppress("DEPRECATION")
      installer = pm.getInstallerPackageName(packageName)
    }
    return mapOf(
      "packageName" to packageName,
      "label" to app.loadLabel(pm).toString(),
      "versionName" to (info.versionName ?: ""),
      "versionCode" to versionCode(info),
      "signers" to signers(info),
      "installer" to installer,
      "updateOwner" to updateOwner,
      "isSystem" to isSystem(info),
      "enabled" to app.enabled,
      "iconUri" to iconUri(packageName, info.lastUpdateTime),
      "permissions" to (info.requestedPermissions?.toList() ?: emptyList<String>())
    )
  }

  private fun iconUri(packageName: String, updated: Long): String? = runCatching {
    val dir = File(context.cacheDir, "icons").apply { mkdirs() }
    val file = File(dir, "$packageName-$updated.png")
    if (!file.exists()) {
      val drawable = context.packageManager.getApplicationIcon(packageName)
      val bitmap = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)
      drawable.setBounds(0, 0, 96, 96)
      drawable.draw(Canvas(bitmap))
      file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    Uri.fromFile(file).toString()
  }.getOrNull()
}
