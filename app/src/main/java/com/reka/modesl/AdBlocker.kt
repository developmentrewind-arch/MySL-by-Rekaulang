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
    private val adUrlPattern = Regex(
        """(?:^|[/._?&=-])(?:ads|advert|advertising|advertisement|adserver|adservice|pagead|sponsor(?:ed)?|promoted)(?:[/._?&=-]|$)""",
        RegexOption.IGNORE_CASE
    )

    @Volatile private var domains: Set<String> = emptySet()
    val blockedCount = AtomicInteger(0)

    val cosmeticScript = """
        (() => {
          if (window.__modeslAdBlockInstalled) return;
          window.__modeslAdBlockInstalled = true;
          const adToken = /(^|[-_\s])(ad|ads|advert|advertisement|sponsor|sponsored|promoted)([-_\s]|$)/i;
          const selector = [
            'iframe[src*="doubleclick.net"]',
            'iframe[src*="googlesyndication.com"]',
            'iframe[src*="googleadservices.com"]',
            '[id^="google_ads_"]',
            '[id^="div-gpt-ad"]',
            '[data-ad-slot]',
            '[data-ad-client]',
            '[data-ad-unit]',
            '[class~="ad"]',
            '[class~="ads"]',
            '[class*="advertisement"]',
            '[class*="sponsored"]'
          ].join(',');
          const hideElement = el => {
            const label = [
              el.id,
              typeof el.className === 'string' ? el.className : '',
              el.getAttribute('aria-label') || '',
              el.getAttribute('data-ad') || ''
            ].join(' ');
            if ((el.matches(selector) || (adToken.test(label) && !el.querySelector('video')))) {
              el.style.setProperty('display', 'none', 'important');
            }
          };
          const hide = root => {
            if (!root || !root.querySelectorAll) return;
            root.querySelectorAll(selector).forEach(hideElement);
            root.querySelectorAll('iframe,div,aside,section').forEach(hideElement);
          };
          hide(document);
          new MutationObserver(records => records.forEach(record =>
            record.addedNodes.forEach(node => {
              if (node.nodeType === 1) {
                hideElement(node);
                hide(node);
              }
            })
          )).observe(document, { childList: true, subtree: true });
        })();
    """.trimIndent()

    fun size(): Int = domains.size

    fun shouldBlockRequest(host: String?, pathAndQuery: String, isMainFrame: Boolean): Boolean {
        if (isVerificationUrl(host, pathAndQuery)) return false
        if (isBlocked(host)) return true
        return !isMainFrame && adUrlPattern.containsMatchIn(pathAndQuery)
    }

    fun isAdUrl(host: String?, pathAndQuery: String): Boolean =
        !isVerificationUrl(host, pathAndQuery) &&
            (isBlocked(host) || adUrlPattern.containsMatchIn(pathAndQuery))

    private fun isVerificationUrl(host: String?, pathAndQuery: String): Boolean {
        val h = host?.lowercase() ?: return false
        val knownProviders = listOf(
            "recaptcha.net",
            "hcaptcha.com",
            "challenges.cloudflare.com",
            "arkoselabs.com",
            "funcaptcha.com",
            "geetest.com"
        )
        if (knownProviders.any { h == it || h.endsWith(".$it") }) return true
        return (h == "google.com" || h.endsWith(".google.com") ||
            h == "gstatic.com" || h.endsWith(".gstatic.com")) &&
            pathAndQuery.contains("recaptcha", ignoreCase = true)
    }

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
