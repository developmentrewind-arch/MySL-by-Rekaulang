package com.reka.modesl

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.net.HttpURLConnection
import java.net.URL

internal object AppUpdater {
    private const val RELEASE_URL =
        "https://api.github.com/repos/developmentrewind-arch/MySL-by-Rekaulang/releases/latest"
    private const val MAX_APK_BYTES = 200L * 1024 * 1024

    data class Release(val tag: String, val apkUrl: String, val sha256: String?)

    fun latestRelease(): Release {
        val connection = URL(RELEASE_URL).openConnection() as HttpURLConnection
        connection.connectTimeout = 15000
        connection.readTimeout = 20000
        connection.setRequestProperty("Accept", "application/vnd.github+json")
        connection.setRequestProperty("User-Agent", "ModeSL-Android")
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IOException("GitHub tidak dapat memberikan informasi rilis (HTTP ${connection.responseCode}).")
            }
            val release = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
            val assets = release.optJSONArray("assets") ?: throw IOException("Rilis terbaru belum memiliki APK.")
            val apk = (0 until assets.length())
                .map { assets.getJSONObject(it) }
                .firstOrNull { it.optString("name").equals("ModeSL.apk", ignoreCase = true) }
                ?: throw IOException("APK ModeSL.apk belum tersedia pada rilis terbaru.")
            val url = apk.optString("browser_download_url")
            if (!url.startsWith("https://")) throw IOException("Alamat unduhan APK tidak valid.")
            val sha256 = apk.opt("digest")?.toString()
                ?.takeIf { it.startsWith("sha256:") }
                ?.removePrefix("sha256:")
            return Release(release.optString("tag_name"), url, sha256)
        } finally {
            connection.disconnect()
        }
    }

    fun isNewerTag(tag: String, installedVersion: String): Boolean {
        val tagParts = versionParts(tag) ?: return true
        val installedParts = versionParts(installedVersion) ?: return true
        for (index in 0 until maxOf(tagParts.size, installedParts.size)) {
            val latest = tagParts.getOrElse(index) { 0 }
            val installed = installedParts.getOrElse(index) { 0 }
            if (latest != installed) return latest > installed
        }
        return false
    }

    fun downloadAndValidate(context: Context, release: Release): File {
        val directory = File(context.cacheDir, "updates")
        if (!directory.exists() && !directory.mkdirs()) throw IOException("Folder pembaruan tidak dapat dibuat.")
        val temporary = File(directory, "ModeSL.apk.download")
        val apk = File(directory, "ModeSL.apk")
        val connection = URL(release.apkUrl).openConnection() as HttpURLConnection
        connection.connectTimeout = 15000
        connection.readTimeout = 30000
        connection.setRequestProperty("User-Agent", "ModeSL-Android")
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IOException("Unduhan APK gagal (HTTP ${connection.responseCode}).")
            }
            val expectedBytes = connection.contentLengthLong
            if (expectedBytes > MAX_APK_BYTES) throw IOException("Ukuran APK melebihi batas.")
            var bytes = 0L
            val digest = MessageDigest.getInstance("SHA-256")
            connection.inputStream.use { input ->
                temporary.outputStream().buffered().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        bytes += count
                        if (bytes > MAX_APK_BYTES) throw IOException("Ukuran APK melebihi batas.")
                        digest.update(buffer, 0, count)
                        output.write(buffer, 0, count)
                    }
                }
            }
            if (bytes == 0L) throw IOException("File APK yang diunduh kosong.")
            if (expectedBytes >= 0 && bytes != expectedBytes) throw IOException("Unduhan APK tidak lengkap.")
            if (release.sha256 != null && !digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
                    .equals(release.sha256, ignoreCase = true)
            ) {
                throw IOException("Checksum APK tidak cocok; pembaruan dibatalkan.")
            }
            validatePackage(context, temporary)
            if (apk.exists() && !apk.delete()) throw IOException("APK lama di cache tidak dapat diganti.")
            if (!temporary.renameTo(apk)) {
                temporary.copyTo(apk, overwrite = true)
                if (!temporary.delete()) throw IOException("File sementara tidak dapat dibersihkan.")
            }
            return apk
        } catch (e: Exception) {
            temporary.delete()
            throw e
        } finally {
            connection.disconnect()
        }
    }

    @Suppress("DEPRECATION")
    private fun validatePackage(context: Context, apkFile: File) {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            PackageManager.GET_SIGNING_CERTIFICATES
        } else {
            PackageManager.GET_SIGNATURES
        }
        val manager = context.packageManager
        val installed = manager.getPackageInfo(context.packageName, flags)
        val candidate = manager.getPackageArchiveInfo(apkFile.absolutePath, flags)
            ?: throw IOException("File unduhan bukan APK yang valid; pembaruan dibatalkan.")
        if (candidate.packageName != context.packageName) {
            throw IOException("APK ini bukan paket ModeSL; pembaruan dibatalkan.")
        }
        val installedVersion = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            installed.longVersionCode
        } else {
            installed.versionCode.toLong()
        }
        val candidateVersion = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            candidate.longVersionCode
        } else {
            candidate.versionCode.toLong()
        }
        if (candidateVersion <= installedVersion) throw IOException("Versi yang dirilis tidak lebih baru dari aplikasi ini.")

        val candidateSigners = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            candidate.signingInfo?.apkContentsSigners
        } else {
            candidate.signatures
        }) ?: throw IOException("Sertifikat APK tidak dapat dibaca; pembaruan dibatalkan.")
        if (candidateSigners.isEmpty()) throw IOException("APK tidak memiliki sertifikat penandatangan.")
        val matchingCertificate = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            candidateSigners.all {
                manager.hasSigningCertificate(
                    context.packageName,
                    it.toByteArray(),
                    PackageManager.CERT_INPUT_RAW_X509
                )
            }
        } else {
            val installedSigners = installed.signatures?.map { it.toCharsString() }?.toSet().orEmpty()
            candidateSigners.map { it.toCharsString() }.toSet() == installedSigners
        }
        if (!matchingCertificate) {
            throw IOException("Sertifikat penandatangan berbeda. Android tidak dapat memperbarui aplikasi ini.")
        }
    }

    private fun versionParts(value: String): List<Int>? {
        val normalized = value.trim().removePrefix("v")
        if (!normalized.matches(Regex("\\d+(\\.\\d+)*"))) return null
        return normalized.split('.').mapNotNull { it.toIntOrNull() }.takeIf { it.isNotEmpty() }
    }
}
