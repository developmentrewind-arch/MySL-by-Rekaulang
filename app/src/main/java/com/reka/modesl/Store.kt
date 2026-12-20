package com.reka.modesl

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Penyimpanan data pengguna (markah, riwayat, sesi tab, aturan situs, ekstensi) dalam JSON. */
class Store(ctx: Context, name: String = "modesl_data") {
    private val sp = ctx.getSharedPreferences(name, Context.MODE_PRIVATE)

    data class Bookmark(val title: String, val url: String, val fav: Boolean)
    data class Visit(val title: String, val url: String, val time: Long)

    private fun arr(key: String): JSONArray =
        try { JSONArray(sp.getString(key, null) ?: "[]") } catch (e: Exception) { JSONArray() }

    private fun obj(key: String): JSONObject =
        try { JSONObject(sp.getString(key, null) ?: "{}") } catch (e: Exception) { JSONObject() }

    private fun put(key: String, v: Any) {
        sp.edit().putString(key, v.toString()).apply()
    }

    // ------------------------------------------------------------ Markah
    private val defaults = listOf(
        Bookmark("DuckDuckGo", "https://duckduckgo.com", true),
        Bookmark("Wikipedia", "https://id.wikipedia.org", true),
        Bookmark("YouTube", "https://m.youtube.com", true),
        Bookmark("GitHub", "https://github.com", true),
        Bookmark("Google", "https://www.google.com", true)
    )

    fun bookmarks(): MutableList<Bookmark> {
        if (!sp.contains("bookmarks")) {
            saveBookmarks(defaults)
            return defaults.toMutableList()
        }
        val a = arr("bookmarks")
        return MutableList(a.length()) { i ->
            val o = a.getJSONObject(i)
            Bookmark(o.optString("t"), o.optString("u"), o.optBoolean("f"))
        }
    }

    fun saveBookmarks(list: List<Bookmark>) {
        val a = JSONArray()
        list.forEach { a.put(JSONObject().put("t", it.title).put("u", it.url).put("f", it.fav)) }
        put("bookmarks", a)
    }

    fun addBookmark(title: String, url: String, fav: Boolean) {
        val list = bookmarks()
        list.removeAll { it.url == url }
        list.add(0, Bookmark(title.ifEmpty { url }, url, fav))
        saveBookmarks(list)
    }

    fun removeBookmark(url: String) {
        val list = bookmarks()
        list.removeAll { it.url == url }
        saveBookmarks(list)
    }

    // ------------------------------------------------------------ Riwayat
    fun visits(): MutableList<Visit> {
        val a = arr("history")
        return MutableList(a.length()) { i ->
            val o = a.getJSONObject(i)
            Visit(o.optString("t"), o.optString("u"), o.optLong("d"))
        }
    }

    private fun saveVisits(list: List<Visit>) {
        val a = JSONArray()
        list.forEach { a.put(JSONObject().put("t", it.title).put("u", it.url).put("d", it.time)) }
        put("history", a)
    }

    fun addVisit(title: String, url: String) {
        val list = visits()
        list.removeAll { it.url == url }
        list.add(0, Visit(title, url, System.currentTimeMillis()))
        saveVisits(list.take(300))
    }

    fun removeVisit(url: String) {
        val list = visits()
        list.removeAll { it.url == url }
        saveVisits(list)
    }

    fun clearHistory() {
        sp.edit().remove("history").apply()
    }

    // ------------------------------------------------------------ Sesi tab
    fun saveSession(urls: List<String>, index: Int) {
        put("session", JSONObject().put("urls", JSONArray(urls)).put("idx", index))
    }

    fun session(): Pair<List<String>, Int> {
        val o = obj("session")
        val a = o.optJSONArray("urls") ?: return Pair(emptyList(), 0)
        return Pair(List(a.length()) { a.optString(it) }, o.optInt("idx", 0))
    }

    // ------------------------------------------------------------ Aturan situs
    fun loadRules(): MutableMap<String, Mode> {
        val o = obj("rules")
        val m = HashMap<String, Mode>()
        o.keys().forEach { k ->
            try { m[k] = Mode.valueOf(o.optString(k)) } catch (e: Exception) { /* abaikan */ }
        }
        return m
    }

    fun saveRules(m: Map<String, Mode>) {
        val o = JSONObject()
        m.forEach { (k, v) -> o.put(k, v.name) }
        put("rules", o)
    }

    fun loadLearned(): MutableSet<String> {
        val a = arr("learned")
        return HashSet<String>().also { s -> for (i in 0 until a.length()) s.add(a.optString(i)) }
    }

    fun saveLearned(s: Set<String>) {
        put("learned", JSONArray(s.toList()))
    }

    // ------------------------------------------------------------ Ekstensi
    fun builtinEnabled(id: String, def: Boolean): Boolean = obj("bi").optBoolean(id, def)

    fun setBuiltinEnabled(id: String, v: Boolean) {
        put("bi", obj("bi").put(id, v))
    }

    fun userScripts(): MutableList<UserScript> {
        val a = arr("scripts")
        return MutableList(a.length()) { i ->
            val o = a.getJSONObject(i)
            UserScript(
                o.optString("id"), o.optString("n"), o.optString("m", "*"), o.optString("c"),
                o.optBoolean("e", true), o.optBoolean("s", false), false
            )
        }
    }

    fun saveUserScripts(list: List<UserScript>) {
        val a = JSONArray()
        list.forEach {
            a.put(
                JSONObject().put("id", it.id).put("n", it.name).put("m", it.match)
                    .put("c", it.code).put("e", it.enabled).put("s", it.atStart)
            )
        }
        put("scripts", a)
    }
}
