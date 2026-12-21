package com.reka.modesl

/** Ekstensi ModeSL = skrip pengguna (JavaScript) yang berjalan di situs yang cocok. */
data class UserScript(
    val id: String,
    val name: String,
    val match: String,
    val code: String,
    val enabled: Boolean,
    val atStart: Boolean,
    val builtin: Boolean
) {
    fun matches(host: String?): Boolean {
        val h = (host ?: return false).lowercase()
        return match.split(',', '\n', ';')
            .map { it.trim().lowercase().removePrefix("https://").removePrefix("http://").substringBefore('/') }
            .filter { it.isNotEmpty() }
            .any { p ->
                if (p == "*") true else {
                    val base = p.removePrefix("*.")
                    h == base || h.endsWith(".$base")
                }
            }
    }
}

class ScriptManager(private val store: Store) {

    fun all(): List<UserScript> =
        Builtins.list.map { it.copy(enabled = store.builtinEnabled(it.id, it.enabled)) } + store.userScripts()

    fun setEnabled(s: UserScript, on: Boolean) {
        if (s.builtin) {
            store.setBuiltinEnabled(s.id, on)
        } else {
            store.saveUserScripts(store.userScripts().map { if (it.id == s.id) it.copy(enabled = on) else it })
        }
    }

    fun save(s: UserScript) {
        val list = store.userScripts()
        val i = list.indexOfFirst { it.id == s.id }
        if (i >= 0) list[i] = s else list.add(s)
        store.saveUserScripts(list)
    }

    fun delete(id: String) {
        store.saveUserScripts(store.userScripts().filter { it.id != id })
    }

    fun forPage(host: String?, early: Boolean): List<UserScript> =
        all().filter { it.enabled && it.atStart == early && it.matches(host) }

    /** Bungkus agar aman: sekali jalan per halaman, dan galat tidak merusak halaman. */
    fun wrap(s: UserScript): String {
        val key = "__ml_" + s.id.filter { it.isLetterOrDigit() }
        return "(function(){try{if(window.$key)return;window.$key=1;\n${s.code}\n}catch(e){console.log('ModeSL ekstensi gagal: '+e);}})();"
    }
}

object Builtins {
    private val COSMETIC = """
var css = '.adsbygoogle,ins.adsbygoogle,[id^="google_ads_"],[id^="div-gpt-ad"],[data-ad-slot],[data-google-query-id],' +
  'iframe[src*="doubleclick.net"],iframe[src*="googlesyndication.com"],.ad-container,.ad-slot,.ad-banner,.advert,.advertisement{display:none!important}';
var s = document.createElement('style'); s.textContent = css;
(document.head || document.documentElement).appendChild(s);
"""

    private val COPY = """
var s = document.createElement('style');
s.textContent = '*{-webkit-user-select:text!important;user-select:text!important}';
(document.head || document.documentElement).appendChild(s);
['contextmenu','copy','cut','paste','selectstart','dragstart'].forEach(function(t){
  document.addEventListener(t, function(e){ e.stopImmediatePropagation(); }, true);
});
"""

    private val DARK = """
var s = document.createElement('style');
s.textContent = 'html{filter:invert(1) hue-rotate(180deg)!important;background:#fff}' +
  'img,video,canvas,picture,iframe{filter:invert(1) hue-rotate(180deg)!important}';
(document.head || document.documentElement).appendChild(s);
"""

    private val FLOATING = """
function sweep(){
  var all = document.body ? document.body.querySelectorAll('*') : [];
  for (var i = 0; i < all.length; i++) {
    var e = all[i], st = getComputedStyle(e);
    if ((st.position === 'fixed' || st.position === 'sticky') && parseInt(st.zIndex || '0', 10) >= 100 &&
        e.getBoundingClientRect().height > 40 && !/^(HEADER|NAV)${'$'}/.test(e.tagName) && !e.querySelector('video')) {
      e.style.setProperty('display', 'none', 'important');
    }
  }
}
setTimeout(sweep, 800); setTimeout(sweep, 3000);
"""

    val list = listOf(
        UserScript("b_cosmetic", "Sembunyikan kotak iklan", "*", COSMETIC, true, true, true),
        UserScript("b_copy", "Aktifkan salin teks dan klik kanan", "*", COPY, false, true, true),
        UserScript("b_dark", "Mode gelap paksa untuk semua situs", "*", DARK, false, true, true),
        UserScript("b_float", "Sembunyikan banner mengambang (eksperimen)", "*", FLOATING, false, false, true)
    )
}
