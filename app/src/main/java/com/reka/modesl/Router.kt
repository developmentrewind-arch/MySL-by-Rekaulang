package com.reka.modesl

enum class Mode { AUTO, PROXY, DIRECT }
enum class Route { DIRECT, PROXY }

/**
 * Aturan akses per situs.
 * - AUTO   : langsung dulu; bila gagal seperti diblokir, otomatis dicoba lewat proxy lalu diingat.
 * - PROXY  : selalu lewat proxy.
 * - DIRECT : selalu langsung.
 */
class Router(private val store: Store, private val prefs: Prefs) {
    private val rules: MutableMap<String, Mode> = store.loadRules()
    private val learned: MutableSet<String> = store.loadLearned()

    data class Entry(val host: String, val mode: Mode, val learned: Boolean)

    fun norm(host: String?): String = (host ?: "").lowercase().removePrefix("www.")

    private fun chain(host: String): Sequence<String> =
        generateSequence(host.takeIf { it.isNotEmpty() }) { h ->
            if (h.contains('.')) h.substringAfter('.') else null
        }

    fun modeFor(host: String?): Mode =
        chain(norm(host)).mapNotNull { rules[it] }.firstOrNull() ?: Mode.AUTO

    fun isLearned(host: String?): Boolean = chain(norm(host)).any { it in learned }

    fun routeFor(host: String?): Route {
        if (prefs.proxyAll) return Route.PROXY
        return when (modeFor(host)) {
            Mode.PROXY -> Route.PROXY
            Mode.DIRECT -> Route.DIRECT
            Mode.AUTO -> if (prefs.autoRoute && isLearned(host)) Route.PROXY else Route.DIRECT
        }
    }

    fun canLearn(host: String?): Boolean =
        prefs.autoRoute && !prefs.proxyAll && modeFor(host) == Mode.AUTO && !isLearned(host)

    fun learn(host: String?) {
        val h = norm(host)
        if (h.isEmpty()) return
        learned.add(h)
        store.saveLearned(learned)
    }

    fun forget(host: String?) {
        val h = norm(host)
        if (learned.removeAll { h == it || h.endsWith(".$it") }) store.saveLearned(learned)
    }

    fun setMode(host: String?, mode: Mode) {
        val h = norm(host)
        if (h.isEmpty()) return
        if (mode == Mode.AUTO) {
            rules.remove(h)
            learned.remove(h)
            store.saveLearned(learned)
        } else {
            rules[h] = mode
        }
        store.saveRules(rules)
    }

    fun learnedCount(): Int = learned.size

    fun entries(): List<Entry> {
        val out = ArrayList<Entry>()
        rules.forEach { (h, m) -> out.add(Entry(h, m, false)) }
        learned.forEach { h -> if (!rules.containsKey(h)) out.add(Entry(h, Mode.PROXY, true)) }
        return out.sortedBy { it.host }
    }

    /** Halaman blokir milik ISP biasanya memakai nama host seperti ini. */
    fun isBlockPage(host: String?): Boolean {
        val h = (host ?: "").lowercase()
        return BLOCK_HOSTS.any { h.contains(it) } ||
            BLOCK_PREFIXES.any { h.startsWith(it) }
    }

    /** Teks halaman pendek yang menyerupai halaman blokir (ISP, pemerintah, geoblok, WAF). */
    fun looksBlocked(text: String?): Boolean {
        val t = (text ?: "").lowercase()
        if (t.isBlank()) return false
        return BLOCK_PHRASES.any { t.contains(it) }
    }

    companion object {
        private val BLOCK_HOSTS = listOf(
            "internetpositif", "internet-positif", "trustpositif", "blockpage",
            "uzone.id", "nawala", "aduankonten"
        )
        private val BLOCK_PREFIXES = listOf("block.", "blocked.", "blokir.", "positif.")
        private val BLOCK_PHRASES = listOf(
            "internet positif", "internetpositif", "trustpositif", "konten negatif",
            "situs ini diblokir", "situs yang anda akses", "diblokir oleh", "telah diblokir",
            "komdigi", "kominfo", "nawala",
            "this site is blocked", "has been blocked", "you have been blocked",
            "not available in your country", "not available in your region",
            "unavailable for legal reasons", "access denied", "restricted in your"
        )
    }
}

/** Dijalankan di halaman; mengembalikan teks kecil (judul + isi) hanya bila halaman pendek. */
const val BLOCK_PROBE_JS =
    "(function(){var b=document.body;var x=b?b.innerText:'';if(x.length>1200)return '';" +
    "return (document.title+' '+x).toLowerCase();})()"

/** Kode HTTP yang sering menandakan blokir/geoblok. */
val BLOCK_STATUS = setOf(403, 406, 451)
