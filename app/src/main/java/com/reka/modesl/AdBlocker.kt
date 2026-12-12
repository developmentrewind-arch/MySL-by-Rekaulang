package com.reka.modesl

import android.content.Context
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicInteger

/** Pemblokir iklan/pelacak tingkat jaringan (berdasarkan domain, termasuk subdomain). */
object AdBlocker {
    private const val LIST_URL = "https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts"

    @Volatile private var domains: Set<String> = emptySet()
    val blockedCount = AtomicInteger(0)

    fun size(): Int = domains.size

    fun load(ctx: Context) {
        val set = HashSet<String>()
        ctx.assets.open("blocklist.txt").bufferedReader().useLines { ls ->
            ls.forEach { parse(it)?.let(set::add) }
        }
        val f = File(ctx.filesDir, "blocklist.txt")
        if (f.exists()) {
            f.bufferedReader().useLines { ls -> ls.forEach { parse(it)?.let(set::add) } }
        }
        domains = set
    }

    private fun parse(raw: String): String? {
        val line = raw.substringBefore('#').trim()
        if (line.isEmpty()) return null
        val parts = line.split(Regex("\\s+"))
        val host = (if (parts.size >= 2) parts[1] else parts[0]).lowercase()
        if (host == "localhost" || !host.contains('.') || host.first().isDigit()) return null
        return host
    }

    fun isBlocked(host: String?): Boolean {
        var h = host?.lowercase() ?: return false
        val set = domains
        while (h.contains('.')) {
            if (set.contains(h)) return true
            h = h.substringAfter('.')
        }
        return false
    }

    /** Unduh daftar hosts publik, simpan, lalu muat ulang. Mengembalikan jumlah domain. */
    fun update(ctx: Context): Int {
        val conn = URL(LIST_URL).openConnection() as HttpURLConnection
        conn.connectTimeout = 15000
        conn.readTimeout = 30000
        try {
            if (conn.responseCode != 200) throw IOException("HTTP ${conn.responseCode}")
            val tmp = File(ctx.filesDir, "blocklist.tmp")
            conn.inputStream.use { i -> tmp.outputStream().use { o -> i.copyTo(o) } }
            tmp.copyTo(File(ctx.filesDir, "blocklist.txt"), overwrite = true)
            tmp.delete()
        } finally {
            conn.disconnect()
        }
        load(ctx)
        return domains.size
    }
}
