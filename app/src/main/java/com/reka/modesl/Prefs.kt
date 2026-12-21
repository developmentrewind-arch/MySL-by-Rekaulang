package com.reka.modesl

import android.content.Context
import android.content.SharedPreferences
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

private class BoolPref(private val sp: SharedPreferences, private val key: String, private val def: Boolean) :
    ReadWriteProperty<Any?, Boolean> {
    override fun getValue(thisRef: Any?, property: KProperty<*>): Boolean = sp.getBoolean(key, def)
    override fun setValue(thisRef: Any?, property: KProperty<*>, value: Boolean) {
        sp.edit().putBoolean(key, value).apply()
    }
}

private class IntPref(private val sp: SharedPreferences, private val key: String, private val def: Int) :
    ReadWriteProperty<Any?, Int> {
    override fun getValue(thisRef: Any?, property: KProperty<*>): Int = sp.getInt(key, def)
    override fun setValue(thisRef: Any?, property: KProperty<*>, value: Int) {
        sp.edit().putInt(key, value).apply()
    }
}

private class StrPref(private val sp: SharedPreferences, private val key: String, private val def: String) :
    ReadWriteProperty<Any?, String> {
    override fun getValue(thisRef: Any?, property: KProperty<*>): String = sp.getString(key, def) ?: def
    override fun setValue(thisRef: Any?, property: KProperty<*>, value: String) {
        sp.edit().putString(key, value).apply()
    }
}

class Prefs(ctx: Context) {
    private val sp = ctx.getSharedPreferences("modesl", Context.MODE_PRIVATE)

    // Privasi
    var adBlock by BoolPref(sp, "adblock", true)
    var httpsOnly by BoolPref(sp, "https_only", true)
    var sendDnt by BoolPref(sp, "send_dnt", true)

    // Akses otomatis
    var autoRoute by BoolPref(sp, "auto_route", true)
    var proxyAll by BoolPref(sp, "proxy_on", false)
    var proxyUrl by StrPref(sp, "proxy_url", DEFAULT_PROXY)

    // Umum
    var searchEngine by IntPref(sp, "search_engine", 0)

    // Aksesibilitas
    var textZoom by IntPref(sp, "text_zoom", 100)
    var forceZoom by BoolPref(sp, "force_zoom", false)
    var highContrast by BoolPref(sp, "high_contrast", false)
    var looseText by BoolPref(sp, "loose_text", false)

    // Keamanan dan hemat RAM
    var ramSaver by BoolPref(sp, "ram_saver", true)
    var clearOnExit by BoolPref(sp, "clear_on_exit", false)
    var safeBrowsing by BoolPref(sp, "safe_browsing", false)

    // Mode Pengembang (dikunci PIN lokal)
    var suPin by StrPref(sp, "su_pin", "")
    var suProfiles by StrPref(sp, "su_profiles", "")
    var suProxyRestore by StrPref(sp, "su_proxy_restore", "")
    /** Super User: bila true, halaman tidak dimuat saat proxy mati (tanpa kebocoran IP). Bila false, otomatis langsung. */
    var suStrictProxy by BoolPref(sp, "su_strict_proxy", false)
    var uaMode by IntPref(sp, "ua_mode", 0) // 0 bawaan, 1 desktop Windows, 2 iPhone
    var debugWeb by BoolPref(sp, "debug_web", false)
    var noCache by BoolPref(sp, "no_cache", false)
    var systemAutofill by BoolPref(sp, "system_autofill", true)

    companion object {
        const val DEFAULT_PROXY = "socks5://127.0.0.1:9050"
    }
}
