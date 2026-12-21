package com.reka.modesl

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.Dialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.provider.Settings
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.text.InputType
import android.text.SpannableString
import android.text.Spanned
import android.text.TextUtils
import android.text.style.RelativeSizeSpan
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.ProfileStore
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.snackbar.Snackbar
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.Socket
import java.net.URL
import java.net.URLConnection
import java.util.Locale
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {

    private data class BrowserProfile(val id: String, val name: String)

    private lateinit var prefs: Prefs
    private lateinit var store: Store
    private lateinit var router: Router
    private val profileStores = mutableMapOf<String, Store>()
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var scripts: ScriptManager

    private lateinit var root: View
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var webHolder: FrameLayout
    private lateinit var startPage: View
    private lateinit var startBox: LinearLayout
    private lateinit var address: EditText
    private lateinit var lock: ImageView
    private lateinit var progress: LinearProgressIndicator
    private lateinit var btnReload: ImageButton
    private lateinit var btnBack: ImageButton
    private lateinit var btnForward: ImageButton
    private lateinit var findBar: View
    private lateinit var findInput: EditText
    private lateinit var findCount: TextView

    private val tabs = mutableListOf<Tab>()
    private val activeProxyDownloads = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private lateinit var cur: Tab
    private var route = Route.DIRECT

    @Volatile private var adBlockOn = true

    private var customView: View? = null
    private var customCb: WebChromeClient.CustomViewCallback? = null

    private var tts: TextToSpeech? = null
    private var speaking = false
    private var libSection = 0

    private var filePathCb: ValueCallback<Array<Uri>>? = null
    private val picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val cb = filePathCb
        filePathCb = null
        cb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
    }

    private fun cookieManagerFor(t: Tab): CookieManager =
        if (t.isSuperUser) WebViewCompat.getProfile(t.web).cookieManager else CookieManager.getInstance()

    private var pendingDownload: (() -> Unit)? = null
    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val p = pendingDownload
        pendingDownload = null
        if (ok) p?.invoke() else snack("Izin penyimpanan ditolak")
    }
    private var pendingUpdateApk: File? = null
    private val installSourceLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            val apk = pendingUpdateApk
            pendingUpdateApk = null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                packageManager.canRequestPackageInstalls() && apk != null
            ) {
                launchUpdateInstaller(apk)
            } else if (apk != null) {
                snack("Izin instalasi belum diaktifkan.")
            }
        }

    private val baseUa: String by lazy {
        WebSettings.getDefaultUserAgent(this).replace("; wv", "").replace(" Version/4.0", "")
    }

    // ============================================================ Siklus hidup

    override fun onCreate(savedInstanceState: Bundle?) {
        prefs = Prefs(this)
        if (prefs.suProxyRestore.isNotEmpty()) {
            prefs.proxyAll = prefs.suProxyRestore == "1"
            prefs.suProxyRestore = ""
        }
        AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_YES)
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_main)

        store = Store(this)
        router = Router(store, prefs)
        scripts = ScriptManager(store)
        adBlockOn = prefs.adBlock

        bindViews()
        val ctl = WindowCompat.getInsetsController(window, window.decorView)
        ctl.isAppearanceLightStatusBars = false
        ctl.isAppearanceLightNavigationBars = false
        WebView.setWebContentsDebuggingEnabled(prefs.debugWeb)

        thread { AdBlocker.load(applicationContext) }
        setupBars()
        setupFind()
        setupBack()
        restoreTabs()
        openFromIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openFromIntent(intent)
    }

    override fun onPause() {
        saveSession()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (::cur.isInitialized) {
            cur.web.resumeTimers()
            cur.web.onResume()
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (prefs.ramSaver && level >= android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
            tabs.forEach { it.web.clearCache(false) }
        }
    }

    override fun onDestroy() {
        if (isFinishing && prefs.clearOnExit) clearAll()
        tts?.shutdown()
        tabs.forEach { it.web.destroy() }
        super.onDestroy()
    }

    private fun bindViews() {
        root = findViewById(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            insets
        }
        swipe = findViewById(R.id.swipe)
        webHolder = findViewById(R.id.web_holder)
        startPage = findViewById(R.id.start)
        startBox = findViewById(R.id.start_box)
        address = findViewById(R.id.address)
        lock = findViewById(R.id.lock)
        progress = findViewById(R.id.progress)
        btnReload = findViewById(R.id.btn_reload)
        btnBack = findViewById(R.id.btn_back)
        btnForward = findViewById(R.id.btn_forward)
        findBar = findViewById(R.id.findbar)
        findInput = findViewById(R.id.find_input)
        findCount = findViewById(R.id.find_count)
    }

    private fun setupBack() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    customView != null -> hideCustom()
                    findBar.visibility == View.VISIBLE -> closeFind()
                    !cur.isStart && cur.web.canGoBack() -> cur.web.goBack()
                    tabs.size > 1 -> closeTab(cur)
                    else -> finish()
                }
            }
        })
    }

    // ============================================================ Tab

    private fun newTab(
        select: Boolean = true,
        profile: BrowserProfile? = if (::cur.isInitialized) profileFor(cur) else null
    ): Tab {
        val web = WebView(this)
        if (profile != null) {
            ProfileStore.getInstance().getOrCreateProfile(profile.id)
            WebViewCompat.setProfile(web, profile.id)
        }
        val t = Tab(web, profile?.id, profile?.name)
        configure(t)
        tabs.add(t)
        if (select) selectTab(t)
        return t
    }

    private fun restoreTabs() {
        val (urls, idx) = store.session()
        if (urls.isEmpty()) {
            newTab(profile = null)
            return
        }
        urls.forEach { u ->
            val t = newTab(select = false, profile = null)
            t.url = u
            t.isStart = u.isEmpty()
        }
        selectTab(tabs[idx.coerceIn(0, tabs.size - 1)])
    }

    private fun saveSession() {
        if (tabs.isEmpty() || !::cur.isInitialized) return
        val regularTabs = tabs.filterNot { it.isSuperUser }
        store.saveSession(
            regularTabs.map { if (it.isStart) "" else it.url },
            regularTabs.indexOf(cur).coerceAtLeast(0)
        )
    }

    private fun storeFor(tab: Tab): Store = tab.profileId?.let { id ->
        profileStores.getOrPut(id) { Store(this, "modesl_profile_$id") }
    } ?: store

    private fun profileFor(tab: Tab): BrowserProfile? {
        val id = tab.profileId ?: return null
        return BrowserProfile(id, tab.profileLabel ?: profileList().firstOrNull { it.id == id }?.name ?: "Profil")
    }

    private fun selectTab(t: Tab) {
        if (::cur.isInitialized && cur !== t && tabs.contains(cur)) snapshot(cur)
        cur = t
        if (!t.loaded && !t.isStart && t.url.isNotEmpty()) {
            go(t, t.url)
        }
        showCurrent()
        // Rute proxy tidak diubah saat berpindah tab agar koneksi tab lain tidak terputus;
        // rute disesuaikan hanya ketika Anda membuka alamat baru.
    }

    private fun closeTab(t: Tab) {
        val i = tabs.indexOf(t)
        if (i < 0) return
        tabs.removeAt(i)
        t.web.stopLoading()
        (t.web.parent as? ViewGroup)?.removeView(t.web)
        t.web.destroy()
        if (tabs.isEmpty()) {
            newTab(profile = null)
        } else if (t === cur) {
            val sameProfileTabs = tabs.filter { it.profileId == t.profileId }
            if (sameProfileTabs.isNotEmpty()) {
                selectTab(sameProfileTabs[minOf(i, sameProfileTabs.size - 1)])
            } else if (t.isSuperUser) {
                suUnlocked = false
                selectTab(tabs.firstOrNull { !it.isSuperUser } ?: tabs.first())
            } else {
                newTab(profile = null)
            }
        }
    }

    private fun openInNewTab(
        url: String,
        select: Boolean = true,
        profile: BrowserProfile? = if (::cur.isInitialized) profileFor(cur) else null
    ) {
        val t = newTab(select, profile)
        go(t, url)
    }

    private fun snapshot(t: Tab) {
        if (t.isStart || t.web.width <= 0 || t.web.height <= 0) return
        try {
            val bmp = Bitmap.createBitmap(t.web.width / 2, t.web.height / 2, Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            c.scale(0.5f, 0.5f)
            t.web.draw(c)
            t.thumb = bmp
        } catch (e: Throwable) {
            /* abaikan */
        }
    }

    private fun showCurrent() {
        // Semua tab yang sudah dimuat tetap terpasang (disembunyikan), bukan dilepas,
        // sehingga koneksi, skrip, dan posisi halaman tetap hidup saat berpindah tab.
        tabs.forEach { t ->
            if (!t.isStart && (t === cur || t.loaded) && t.web.parent !== webHolder) {
                (t.web.parent as? ViewGroup)?.removeView(t.web)
                webHolder.addView(t.web)
            }
            if (t.web.parent === webHolder) {
                t.web.visibility = if (t === cur && !t.isStart) View.VISIBLE else View.GONE
            }
        }
        if (cur.isStart) {
            swipe.visibility = View.GONE
            startPage.visibility = View.VISIBLE
            buildStart()
        } else {
            startPage.visibility = View.GONE
            swipe.visibility = View.VISIBLE
        }
        progress.visibility = if (cur.loading) View.VISIBLE else View.INVISIBLE
        updateReloadIcon()
        updateAddress()
        updateNav()
    }

    private fun showTabs() {
        snapshot(cur)
        val d = Dialog(this, R.style.Theme_ModeSL_Full)
        val v = layoutInflater.inflate(R.layout.dialog_tabs, null)
        d.setContentView(v)
        d.window?.let { w ->
            WindowCompat.setDecorFitsSystemWindows(w, false)
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
        ViewCompat.setOnApplyWindowInsetsListener(v) { view, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(b.left, b.top, b.right, b.bottom)
            insets
        }
        val list = v.findViewById<RecyclerView>(R.id.tabs_list)
        val count = v.findViewById<TextView>(R.id.tabs_count)
        val contextTabs = tabs.filter { it.profileId == cur.profileId }.toMutableList()
        fun updateCount() { count.text = "${contextTabs.size} Tab" }
        lateinit var adapter: TabAdapter
        adapter = TabAdapter(contextTabs, { cur }, { t -> selectTab(t); d.dismiss() }, { t ->
            closeTab(t)
            contextTabs.remove(t)
            updateCount()
            adapter.notifyDataSetChanged()
        })
        list.layoutManager = GridLayoutManager(this, 2)
        list.adapter = adapter
        updateCount()
        v.findViewById<View>(R.id.tabs_add).setOnClickListener {
            newTab()
            d.dismiss()
            address.requestFocus()
            (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(address, 0)
        }
        v.findViewById<View>(R.id.tabs_done).setOnClickListener { d.dismiss() }
        d.show()
    }

    // ============================================================ WebView

    @SuppressLint("SetJavaScriptEnabled")
    private fun configure(t: Tab) {
        val web = t.web
        web.importantForAutofill = if (prefs.systemAutofill) {
            View.IMPORTANT_FOR_AUTOFILL_YES
        } else {
            View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        }
        web.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            setGeolocationEnabled(false)
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(true)
            mixedContentMode = if (prefs.httpsOnly) WebSettings.MIXED_CONTENT_NEVER_ALLOW
            else WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = prefs.textZoom
            userAgentString = uaFor()
            mediaPlaybackRequiresUserGesture = true
            cacheMode = if (prefs.noCache) WebSettings.LOAD_NO_CACHE else WebSettings.LOAD_DEFAULT
        }
        web.setBackgroundColor(Color.BLACK)
        applyDark(web)
        applySafety(web)
        val cookieManager = cookieManagerFor(t)
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(web, false)
        web.webViewClient = TabClient(t)
        web.webChromeClient = TabChrome(t)
        web.setDownloadListener { url, ua, cd, mime, _ -> download(t, url, ua, cd, mime) }
        web.setOnLongClickListener { onLongPress(web) }
        web.setFindListener { ord, total, _ ->
            findCount.text = if (total == 0) "0" else "${ord + 1}/$total"
        }
        syncRtc(t)
        syncAdBlocker(t)
    }

    private fun applySafety(web: WebView) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SAFE_BROWSING_ENABLE)) {
            WebSettingsCompat.setSafeBrowsingEnabled(web.settings, prefs.safeBrowsing)
        }
    }

    private fun uaFor(): String = when (prefs.uaMode) {
        1 -> WIN_UA
        2 -> IOS_UA
        else -> baseUa
    }

    @Suppress("DEPRECATION")
    private fun applyDark(web: WebView) {
        // Selalu gelap: tidak ada opsi untuk mematikannya.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(web.settings, true)
        } else if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
            WebSettingsCompat.setForceDark(web.settings, WebSettingsCompat.FORCE_DARK_ON)
        }
    }

    private inner class TabClient(private val t: Tab) : WebViewClient() {

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (prefs.debugWeb) logRequest(request)
            if (adBlockOn && AdBlocker.shouldBlockRequest(
                    request.url.host,
                    request.url.encodedPath.orEmpty() + request.url.encodedQuery?.let { "?$it" }.orEmpty(),
                    request.isForMainFrame
                )) {
                AdBlocker.blockedCount.incrementAndGet()
                return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }
            return null
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            val scheme = u.scheme ?: return true
            when (scheme) {
                "http", "https" -> { /* lanjut */ }
                "tel", "mailto", "sms" -> {
                    if (t.isSuperUser) snack("Tautan aplikasi tidak dibuka dari Mode Super User.")
                    else openExternal(u)
                    return true
                }
                else -> return true
            }
            if (!request.isForMainFrame) return false
            val host = u.host
            val pathAndQuery = u.encodedPath.orEmpty() + u.encodedQuery?.let { "?$it" }.orEmpty()
            if (adBlockOn && AdBlocker.isAdUrl(host, pathAndQuery)) {
                AdBlocker.blockedCount.incrementAndGet()
                return true
            }
            if (router.isBlockPage(host)) {
                tryProxyFallback(t)
                return true
            }
            if (scheme == "http" && prefs.httpsOnly) {
                go(t, u.buildUpon().scheme("https").build().toString())
                return true
            }
            if (request.method == "GET" && router.routeFor(host) != route) {
                go(t, u.toString())
                return true
            }
            t.errorUrl = null
            t.pendingUrl = u.toString()
            return false
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            t.loading = true
            t.loaded = true
            armWatchdog(t, url)
            if (url != t.errorUrl) t.errorUrl = null
            if (!t.isError) t.url = url
            if (t === cur) {
                progress.visibility = View.VISIBLE
                progress.setProgressCompat(5, false)
                updateReloadIcon()
                updateAddress()
            }
        }

        override fun onPageCommitVisible(view: WebView, url: String) {
            injectAdBlocker(t)
            injectMiniPlayer(t)
            injectAll(t, true)
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            if (!t.isError) t.url = url
            if (t === cur) {
                updateAddress()
                updateNav()
            }
        }

        override fun onPageFinished(view: WebView, url: String) {
            t.loading = false
            t.title = view.title ?: ""
            if (t === cur) {
                progress.visibility = View.INVISIBLE
                updateReloadIcon()
                updateNav()
            }
            disarmWatchdog(t)
            if (t.isError) return
            injectAdBlocker(t)
            injectMiniPlayer(t)
            checkBlockedContent(t, url)
            injectAll(t, true)
            injectAll(t, false)
            if (!t.isStart && url.startsWith("http")) {
                storeFor(t).addVisit(t.title.ifEmpty { Uri.parse(url).host ?: url }, url)
            }
        }

        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            val errHost = Uri.parse(error.url).host
            val pageHost = Uri.parse(t.pendingUrl ?: t.url).host
            if (router.norm(errHost) != router.norm(pageHost)) return
            if (route == Route.DIRECT && tryProxyFallback(t)) return
            snack("Sertifikat situs tidak valid. Koneksi diblokir.")
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
            if (!request.isForMainFrame) return
            val code = errorResponse.statusCode
            if (code !in BLOCK_STATUS) return
            if (route == Route.DIRECT && tryProxyFallback(t)) return
            if (route == Route.PROXY && t.retried) router.forget(request.url.host)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            disarmWatchdog(t)
            val code = error.errorCode
            val blockLike = code == ERROR_HOST_LOOKUP || code == ERROR_CONNECT || code == ERROR_TIMEOUT ||
                code == ERROR_IO || code == ERROR_FAILED_SSL_HANDSHAKE || code == ERROR_UNKNOWN ||
                code == ERROR_REDIRECT_LOOP || code == ERROR_PROXY_AUTHENTICATION
            if (route == Route.DIRECT && blockLike && tryProxyFallback(t)) return
            val failing = request.url.toString()
            if (route == Route.PROXY && t.isSuperUser && !prefs.suStrictProxy && prefs.proxyAll && blockLike) {
                prefs.proxyAll = false
                snack("Proxy tidak merespons. Super User dialihkan ke koneksi langsung (IP asli tidak disamarkan).")
                go(t, failing)
                return
            }
            if (route == Route.PROXY && t.retried) router.forget(request.url.host)
            t.errorUrl = failing
            val msg = if (route == Route.PROXY)
                "Gagal lewat proxy. Pastikan Orbot atau proxy Anda tersambung (Pengaturan → Akses otomatis)."
            else
                "Periksa koneksi internet. Bila situs diblokir, atur proxy di Pengaturan → Akses otomatis."
            view.loadDataWithBaseURL(failing, errorHtml(failing, msg), "text/html", "utf-8", failing)
        }
    }

    private inner class TabChrome(private val t: Tab) : WebChromeClient() {

        override fun onProgressChanged(view: WebView?, newProgress: Int) {
            if (t === cur) progress.setProgressCompat(newProgress, true)
        }

        override fun onReceivedTitle(view: WebView?, title: String?) {
            t.title = title ?: ""
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            callback.invoke(origin, false, false)
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            request.deny()
        }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (!isUserGesture) return false
            val nt = newTab(profile = profileFor(t))
            nt.isStart = false
            nt.loaded = true
            showCurrent()
            val transport = resultMsg.obj as WebView.WebViewTransport
            transport.webView = nt.web
            resultMsg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView?) {
            tabs.firstOrNull { it.web === window }?.let { closeTab(it) }
        }

        override fun onShowFileChooser(
            webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, params: FileChooserParams
        ): Boolean {
            filePathCb?.onReceiveValue(null)
            filePathCb = filePathCallback
            return try {
                picker.launch(params.createIntent())
                true
            } catch (e: Exception) {
                filePathCb = null
                false
            }
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (customView != null) {
                callback.onCustomViewHidden()
                return
            }
            customView = view
            customCb = callback
            (window.decorView as FrameLayout).addView(
                view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            )
            WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.systemBars())
        }

        override fun onHideCustomView() {
            hideCustom()
        }
    }

    private fun hideCustom() {
        val v = customView ?: return
        (window.decorView as FrameLayout).removeView(v)
        customView = null
        WindowCompat.getInsetsController(window, window.decorView).show(WindowInsetsCompat.Type.systemBars())
        customCb?.onCustomViewHidden()
        customCb = null
    }

    private fun errorHtml(url: String, msg: String): String {
        val safe = TextUtils.htmlEncode(url)
        return "<html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>" +
            "body{font-family:sans-serif;margin:0;padding:48px 28px;color:#eee;background:#000}" +
            "h2{margin-top:0}a{display:inline-block;margin-top:18px;padding:12px 22px;border-radius:12px;" +
            "background:#007aff;color:#fff;text-decoration:none}</style></head><body>" +
            "<h2>Tidak dapat membuka halaman</h2><p>" + TextUtils.htmlEncode(msg) + "</p><p>" + safe + "</p>" +
            "<a href=\"" + safe + "\">Coba lagi</a></body></html>"
    }

    // ============================================================ Akses otomatis (rute)

    private fun headers(): Map<String, String> =
        if (prefs.sendDnt) mapOf("Sec-GPC" to "1", "DNT" to "1") else emptyMap()

    /** Muat URL di tab dengan rute (langsung/proxy) yang sesuai aturan situs. */
    private fun go(t: Tab, url: String) {
        t.pendingUrl = url
        t.errorUrl = null
        t.isStart = false
        t.loaded = true
        t.url = url
        if (t === cur) showCurrent()
        val r = router.routeFor(Uri.parse(url).host)
        withRoute(r) { t.web.loadUrl(url, headers()) }
    }

    private fun withRoute(r: Route, then: () -> Unit) {
        if (r == route || !WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            then()
            return
        }
        val exec = ContextCompat.getMainExecutor(this)
        if (r == Route.PROXY) {
            // Tanpa aturan DIRECT: bila proxy mati, koneksi gagal (tidak bocor ke IP asli).
            val cfg = ProxyConfig.Builder().addProxyRule(prefs.proxyUrl).build()
            ProxyController.getInstance().setProxyOverride(cfg, exec) {
                route = Route.PROXY
                tabs.forEach { syncRtc(it) }
                updateAddress()
                then()
            }
        } else {
            ProxyController.getInstance().clearProxyOverride(exec) {
                route = Route.DIRECT
                tabs.forEach { syncRtc(it) }
                updateAddress()
                then()
            }
        }
    }

    /** Bila halaman menggantung (koneksi di-drop diam-diam) tanpa kemajuan, coba lewat proxy. */
    private fun armWatchdog(t: Tab, url: String) {
        disarmWatchdog(t)
        val host = Uri.parse(url).host ?: return
        if (route != Route.DIRECT || t.retried || !router.canLearn(host)) return
        val r = Runnable {
            if (t.loading && !t.isError && t.web.progress < 40) tryProxyFallback(t)
        }
        t.watchdog = r
        ui.postDelayed(r, 15000)
    }

    private fun disarmWatchdog(t: Tab) {
        t.watchdog?.let { ui.removeCallbacks(it) }
        t.watchdog = null
    }

    /** Deteksi halaman blokir ISP/pemerintah/geoblok yang tampil sebagai halaman biasa. */
    private fun checkBlockedContent(t: Tab, url: String) {
        if (!url.startsWith("http")) return
        val host = Uri.parse(url).host
        if (route == Route.DIRECT) {
            if (t.retried || !router.canLearn(host)) return
            if (router.isBlockPage(host)) { tryProxyFallback(t); return }
            t.web.evaluateJavascript(BLOCK_PROBE_JS) { raw ->
                val text = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull().orEmpty()
                if (router.looksBlocked(text)) tryProxyFallback(t)
            }
        } else if (t.retried) {
            // Lewat proxy pun masih halaman blokir: jangan diingat sebagai situs "butuh proxy".
            t.web.evaluateJavascript(BLOCK_PROBE_JS) { raw ->
                val text = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull().orEmpty()
                if (router.looksBlocked(text)) router.forget(host)
            }
        }
    }

    /** Dipanggil saat muat langsung gagal seperti diblokir. Mengembalikan true bila percobaan proxy dimulai. */
    private fun tryProxyFallback(t: Tab): Boolean {
        val target = t.pendingUrl ?: return false
        val host = Uri.parse(target).host ?: return false
        if (t.retried || !router.canLearn(host)) return false
        t.retried = true
        reachable(prefs.proxyUrl) { ok ->
            if (!ok) {
                snack("Situs ini tampaknya diblokir. Sambungkan proxy (mis. Orbot) agar dibuka otomatis.")
            } else {
                router.learn(host)
                snack("Situs diblokir. Dialihkan otomatis lewat proxy.")
                go(t, target)
            }
        }
        return true
    }

    /** WebRTC bisa membocorkan IP asli di luar proxy, jadi dimatikan selama rute proxy aktif. */
    private fun syncRtc(t: Tab) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        t.rtc?.remove()
        t.rtc = null
        if (route == Route.PROXY) t.rtc = WebViewCompat.addDocumentStartJavaScript(t.web, RTC_JS, setOf("*"))
    }

    private fun syncAdBlocker(t: Tab) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            t.adBlockScript?.remove()
            t.adBlockScript = if (adBlockOn) {
                WebViewCompat.addDocumentStartJavaScript(t.web, AdBlocker.cosmeticScript, setOf("*"))
            } else null
        }
    }

    private fun injectAdBlocker(t: Tab) {
        if (adBlockOn && !t.isError && !t.isStart) {
            t.web.evaluateJavascript(AdBlocker.cosmeticScript, null)
        }
    }

    private fun injectMiniPlayer(t: Tab) {
        if (!t.isError && !t.isStart) t.web.evaluateJavascript(VIDEO_MINI_PLAYER_JS, null)
    }

    private fun reachable(url: String, cb: (Boolean) -> Unit) {
        val u = Uri.parse(url)
        val host = u.host
        val port = u.port
        thread {
            val ok = host != null && port > 0 &&
                runCatching { Socket().use { it.connect(InetSocketAddress(host, port), 1500) } }.isSuccess
            runOnUiThread { cb(ok) }
        }
    }

    // ============================================================ Bilah alamat & navigasi

    private fun setupBars() {
        val aa = findViewById<TextView>(R.id.btn_aa)
        val s = SpannableString("AA")
        s.setSpan(RelativeSizeSpan(0.7f), 0, 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        aa.text = s
        aa.setOnClickListener { showPageMenu() }

        address.setOnEditorActionListener { _, actionId, event ->
            val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
            if (actionId == EditorInfo.IME_ACTION_GO || enter) {
                navigate(address.text.toString())
                hideKeyboard()
                address.clearFocus()
                true
            } else false
        }
        address.setOnFocusChangeListener { _, focused ->
            if (focused) {
                address.gravity = Gravity.START or Gravity.CENTER_VERTICAL
                lock.visibility = View.GONE
                address.setText(if (cur.isStart) "" else cur.url)
                address.post { address.selectAll() }
            } else {
                address.gravity = Gravity.CENTER
                updateAddress()
            }
        }

        btnBack.setOnClickListener { if (!cur.isStart && cur.web.canGoBack()) cur.web.goBack() }
        btnForward.setOnClickListener { if (!cur.isStart && cur.web.canGoForward()) cur.web.goForward() }
        btnReload.setOnClickListener {
            when {
                cur.isStart -> buildStart()
                cur.loading -> cur.web.stopLoading()
                cur.isError -> go(cur, cur.url)
                else -> cur.web.reload()
            }
        }
        findViewById<ImageButton>(R.id.btn_share).setOnClickListener { if (!cur.isStart) share(cur.url) }
        findViewById<ImageButton>(R.id.btn_library).setOnClickListener { showLibrary() }
        val tabsBtn = findViewById<ImageButton>(R.id.btn_tabs)
        tabsBtn.setOnClickListener { showTabs() }
        tabsBtn.setOnLongClickListener { newTab(); true }

        swipe.setOnChildScrollUpCallback { _, _ -> ::cur.isInitialized && cur.web.scrollY > 0 }
        swipe.setOnRefreshListener {
            if (!cur.isStart) { if (cur.isError) go(cur, cur.url) else cur.web.reload() }
            swipe.postDelayed({ swipe.isRefreshing = false }, 600)
        }
    }

    private fun updateAddress() {
        if (!::address.isInitialized || !::cur.isInitialized || address.hasFocus()) return
        val u = cur.url
        if (cur.isStart || u.isEmpty()) {
            address.setText("")
            lock.visibility = View.GONE
            return
        }
        val host = Uri.parse(u).host ?: u
        address.setText(host.removePrefix("www."))
        val secure = u.startsWith("https://")
        lock.visibility = if (secure) View.VISIBLE else View.GONE
        val proxied = route == Route.PROXY && router.routeFor(host) == Route.PROXY
        lock.setColorFilter(if (proxied) cAccent() else cSecondary())
    }

    private fun updateNav() {
        btnBack.alpha = if (!cur.isStart && cur.web.canGoBack()) 1f else 0.35f
        btnForward.alpha = if (!cur.isStart && cur.web.canGoForward()) 1f else 0.35f
    }

    private fun updateReloadIcon() {
        val loading = cur.loading
        btnReload.setImageResource(if (loading) R.drawable.ic_close else R.drawable.ic_refresh)
    }

    private fun navigate(input: String) {
        val url = toUrl(input) ?: return
        cur.retried = false
        go(cur, url)
    }

    private fun toUrl(input: String): String? {
        val s = input.trim()
        return when {
            s.isEmpty() -> null
            s.startsWith("https://") -> s
            s.startsWith("http://") -> if (prefs.httpsOnly) "https://" + s.removePrefix("http://") else s
            s.contains(' ') || (!s.contains('.') && !s.startsWith("localhost")) ->
                ENGINES[prefs.searchEngine.coerceIn(0, ENGINES.size - 1)].second + Uri.encode(s)
            else -> "https://$s"
        }
    }

    private fun openFromIntent(i: Intent?) {
        val data = i?.data ?: return
        if (data.scheme == "http" || data.scheme == "https") openInNewTab(data.toString())
    }

    private fun hideKeyboard() {
        (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(address.windowToken, 0)
    }

    // ============================================================ Halaman awal (Favorit)

    private val tileColors = intArrayOf(
        0xFF5856D6.toInt(), 0xFFFF9500.toInt(), 0xFF34C759.toInt(), 0xFFFF2D55.toInt(),
        0xFF007AFF.toInt(), 0xFFAF52DE.toInt(), 0xFF5AC8FA.toInt(), 0xFFFF3B30.toInt()
    )

    private fun buildStart() {
        startBox.removeAllViews()
        startBox.addView(tv(if (cur.isSuperUser) "Mode Super User" else "Favorit", 22f, cLabel(), true))
        if (cur.isSuperUser) {
            startBox.addView(tv("Profil web dan data penjelajahan terpisah", 14f, cSecondary()))
        }
        val favs = storeFor(cur).bookmarks().filter { it.fav }
        favs.chunked(4).forEach { items ->
            val row = LinearLayout(this)
            row.orientation = LinearLayout.HORIZONTAL
            items.forEach { b -> row.addView(tile(b), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)) }
            repeat(4 - items.size) { row.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f)) }
            val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            lp.topMargin = dp(16)
            startBox.addView(row, lp)
        }
        if (favs.isEmpty()) {
            startBox.addView(tv("Belum ada favorit. Buka situs, ketuk aA, lalu Tambah ke Favorit.", 14f, cSecondary()))
        }

        val card = LinearLayout(this)
        card.orientation = LinearLayout.VERTICAL
        card.background = ContextCompat.getDrawable(this, R.drawable.bg_card)
        card.setPadding(dp(16), dp(14), dp(16), dp(14))
        card.addView(tv("Laporan privasi", 17f, cLabel(), true))
        card.addView(tv("${AdBlocker.blockedCount.get()} iklan dan pelacak diblokir sesi ini", 14f, cSecondary()).also { it.setPadding(0, dp(6), 0, 0) })
        card.addView(tv("${router.learnedCount()} situs dialihkan otomatis lewat proxy", 14f, cSecondary()).also { it.setPadding(0, dp(2), 0, 0) })
        card.isClickable = true
        card.isFocusable = true
        card.setOnClickListener { showSettings() }
        val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        lp.topMargin = dp(28)
        startBox.addView(card, lp)
    }

    private fun tile(b: Store.Bookmark): View {
        val box = LinearLayout(this)
        box.orientation = LinearLayout.VERTICAL
        box.gravity = Gravity.CENTER_HORIZONTAL
        box.isClickable = true
        box.isFocusable = true
        box.contentDescription = b.title
        val host = Uri.parse(b.url).host ?: b.url
        val icon = TextView(this)
        icon.text = (b.title.firstOrNull() ?: '?').uppercase()
        icon.gravity = Gravity.CENTER
        icon.setTextColor(Color.WHITE)
        icon.typeface = Typeface.DEFAULT_BOLD
        icon.textSize = 24f
        val bg = GradientDrawable()
        bg.cornerRadius = dp(14).toFloat()
        bg.setColor(tileColors[(host.hashCode() and 0x7fffffff) % tileColors.size])
        icon.background = bg
        box.addView(icon, LinearLayout.LayoutParams(dp(60), dp(60)))
        val label = tv(b.title, 12f, cSecondary())
        label.maxLines = 1
        label.ellipsize = TextUtils.TruncateAt.END
        label.gravity = Gravity.CENTER
        label.setPadding(0, dp(6), 0, dp(4))
        box.addView(label, LinearLayout.LayoutParams(dp(72), ViewGroup.LayoutParams.WRAP_CONTENT))
        box.setOnClickListener { navigate(b.url) }
        box.setOnLongClickListener {
            MaterialAlertDialogBuilder(this)
                .setTitle(b.title)
                .setItems(arrayOf("Hapus dari Favorit", "Hapus markah")) { _, i ->
                    val currentStore = storeFor(cur)
                    if (i == 0) currentStore.addBookmark(b.title, b.url, false) else currentStore.removeBookmark(b.url)
                    buildStart()
                }.show()
            true
        }
        return box
    }

    // ============================================================ Menu aA (pengaturan halaman)

    private fun showPageMenu() {
        val t = cur
        val host = if (t.isStart) null else Uri.parse(t.url).host
        Sheet(this, if (t.isSuperUser) "Super User" else host?.removePrefix("www.") ?: "ModeSL") {
            textSizeRow()
            if (host != null) {
                section("Halaman ini")
                toggle("Minta situs desktop", t.desktop) { setDesktop(t, it) }
                item("Aturan akses situs", modeLabel(router.modeFor(host)), routeInfo(host)) {
                    dismiss(); pickRule(host)
                }
                item("Tampilan pembaca") { dismiss(); readerMode() }
                item(if (speaking) "Berhenti membaca" else "Bacakan halaman") { dismiss(); toggleSpeak() }
                item("Cari di halaman") { dismiss(); openFind() }
                item("Tambah ke Favorit") {
                    storeFor(t).addBookmark(t.title.ifEmpty { host }, t.url, true)
                    dismiss(); snack("Ditambahkan ke Favorit")
                }
                item("Tambah markah") {
                    storeFor(t).addBookmark(t.title.ifEmpty { host }, t.url, false)
                    dismiss(); snack("Markah tersimpan")
                }
                item("Salin tautan") { copyText(t.url); dismiss(); snack("Tautan disalin") }
            }
            section("ModeSL")
            if (t.isSuperUser) {
                item("Keluar Mode Super User") { dismiss(); exitSuperUser() }
            }
            item("Ekstensi") { dismiss(); showExtensions() }
            item("Pengaturan") { dismiss(); showSettings() }
        }
    }

    private fun Sheet.textSizeRow() {
        section("Ukuran teks")
        val row = LinearLayout(act)
        row.orientation = LinearLayout.HORIZONTAL
        row.gravity = Gravity.CENTER_VERTICAL
        val pct = tv("${prefs.textZoom}%", 16f, cLabel(), true)
        pct.gravity = Gravity.CENTER
        fun step(label: String, sp: Float, desc: String, delta: Int): TextView {
            val s = tv(label, sp, cAccent(), true)
            s.gravity = Gravity.CENTER
            s.minWidth = dp(64)
            s.minHeight = dp(48)
            s.contentDescription = desc
            s.isClickable = true
            s.isFocusable = true
            s.setOnClickListener {
                setTextZoom(prefs.textZoom + delta)
                pct.text = "${prefs.textZoom}%"
            }
            return s
        }
        row.addView(step("A", 14f, "Perkecil teks", -10))
        row.addView(pct, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(step("A", 26f, "Perbesar teks", 10))
        box.addView(row)
    }

    private fun setTextZoom(v: Int) {
        prefs.textZoom = v.coerceIn(50, 300)
        tabs.forEach { it.web.settings.textZoom = prefs.textZoom }
    }

    private fun setDesktop(t: Tab, on: Boolean) {
        t.desktop = on
        t.web.settings.userAgentString = if (on) (if (prefs.uaMode == 1) WIN_UA else DESKTOP_UA) else uaFor()
        if (!t.isStart) t.web.reload()
    }

    private fun modeLabel(m: Mode): String = when (m) {
        Mode.AUTO -> "Otomatis"
        Mode.PROXY -> "Proxy"
        Mode.DIRECT -> "Langsung"
    }

    private fun routeInfo(host: String): String {
        val r = router.routeFor(host)
        val learned = if (router.isLearned(host) && router.modeFor(host) == Mode.AUTO) " (dipelajari otomatis)" else ""
        return "Rute saat ini: " + (if (r == Route.PROXY) "lewat proxy" else "langsung") + learned
    }

    private fun pickRule(host: String) {
        choose(
            "Aturan untuk ${router.norm(host)}",
            listOf("Otomatis (coba langsung, lalu proxy bila diblokir)", "Selalu lewat proxy", "Selalu langsung"),
            router.modeFor(host).ordinal
        ) { i ->
            router.setMode(host, Mode.values()[i])
            if (!cur.isStart) { cur.retried = false; go(cur, cur.url) }
        }
    }

    // ============================================================ Mode pembaca, TTS, cari

    private fun readerMode() {
        cur.web.evaluateJavascript(READER_JS) { r ->
            if (r != null && r.contains("NO")) snack("Tidak ditemukan artikel di halaman ini")
        }
    }

    private fun decodeJs(raw: String?): String = try {
        (JSONTokener(raw ?: "null").nextValue() as? String) ?: ""
    } catch (e: Exception) {
        ""
    }

    private fun toggleSpeak() {
        if (speaking) {
            tts?.stop()
            speaking = false
            snack("Berhenti membaca")
            return
        }
        val begin = {
            cur.web.evaluateJavascript("(document.body&&document.body.innerText||'').substring(0,30000)") { raw ->
                speakText(decodeJs(raw))
            }
        }
        if (tts == null) {
            tts = TextToSpeech(this) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    tts?.setLanguage(Locale.getDefault())
                    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) {
                            if (utteranceId == "ml_last") speaking = false
                        }
                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) { speaking = false }
                    })
                    begin()
                } else {
                    tts = null
                    snack("Mesin suara (text-to-speech) tidak tersedia")
                }
            }
        } else begin()
    }

    private fun speakText(text: String) {
        if (text.isBlank()) { snack("Tidak ada teks untuk dibacakan"); return }
        val chunks = ArrayList<String>()
        var rest = text.trim()
        while (rest.length > 3500) {
            var cut = rest.lastIndexOf(". ", 3500)
            if (cut < 1000) cut = rest.lastIndexOf(' ', 3500)
            if (cut < 1) cut = 3500
            chunks.add(rest.substring(0, cut + 1))
            rest = rest.substring(cut + 1).trim()
        }
        if (rest.isNotEmpty()) chunks.add(rest)
        speaking = true
        chunks.forEachIndexed { i, c ->
            val id = if (i == chunks.size - 1) "ml_last" else "ml$i"
            tts?.speak(c, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, id)
        }
        snack("Membacakan halaman…")
    }

    private fun setupFind() {
        findInput.doAfterTextChanged { e ->
            val q = e?.toString() ?: ""
            if (q.isEmpty()) { cur.web.clearMatches(); findCount.text = "" } else cur.web.findAllAsync(q)
        }
        findInput.setOnEditorActionListener { _, _, _ -> cur.web.findNext(true); true }
        findViewById<View>(R.id.find_next).setOnClickListener { cur.web.findNext(true) }
        findViewById<View>(R.id.find_prev).setOnClickListener { cur.web.findNext(false) }
        findViewById<View>(R.id.find_done).setOnClickListener { closeFind() }
    }

    private fun openFind() {
        findBar.visibility = View.VISIBLE
        findInput.requestFocus()
        (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(findInput, 0)
    }

    private fun closeFind() {
        findBar.visibility = View.GONE
        findInput.setText("")
        cur.web.clearMatches()
        (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(findInput.windowToken, 0)
        root.requestFocus()
    }

    // ============================================================ Injeksi ekstensi & aksesibilitas

    private fun injectAll(t: Tab, early: Boolean) {
        if (t.isError || t.isStart) return
        val host = Uri.parse(t.url).host
        scripts.forPage(host, early).forEach { t.web.evaluateJavascript(scripts.wrap(it), null) }
        injectA11y(t)
    }

    private fun injectA11y(t: Tab) {
        var css = ""
        if (prefs.highContrast) css += "html{filter:contrast(1.3)!important}a{text-decoration:underline!important}"
        if (prefs.looseText) css += "body,body *{line-height:1.6!important;letter-spacing:.03em!important;word-spacing:.1em!important}"
        var js = ""
        if (css.isNotEmpty()) {
            js += "if(!window.__ml_css){window.__ml_css=1;var s=document.createElement('style');" +
                "s.textContent=" + JSONObject.quote(css) + ";(document.head||document.documentElement).appendChild(s);}"
        }
        if (prefs.forceZoom) {
            js += "(function(){var m=document.querySelector('meta[name=viewport]');" +
                "if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}" +
                "m.content='width=device-width,initial-scale=1,maximum-scale=10,user-scalable=yes';})();"
        }
        if (js.isNotEmpty()) t.web.evaluateJavascript(js, null)
    }

    // ============================================================ Menu tekan lama, bagikan, unduh

    private fun onLongPress(web: WebView): Boolean {
        val r = web.hitTestResult
        val extra = r.extra
        when (r.type) {
            WebView.HitTestResult.SRC_ANCHOR_TYPE -> { if (extra != null) showLinkMenu(extra, null) else return false }
            WebView.HitTestResult.IMAGE_TYPE -> { if (extra != null) showLinkMenu(null, extra) else return false }
            WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE -> {
                val h = object : Handler(Looper.getMainLooper()) {
                    override fun handleMessage(msg: Message) {
                        val link = msg.data.getString("url")
                        if (link != null) showLinkMenu(link, extra)
                    }
                }
                web.requestFocusNodeHref(h.obtainMessage())
            }
            else -> return false
        }
        return true
    }

    private fun showLinkMenu(link: String?, image: String?) {
        val labels = ArrayList<String>()
        val actions = ArrayList<() -> Unit>()
        fun opt(label: String, f: () -> Unit) { labels.add(label); actions.add(f) }
        if (link != null) {
            opt("Buka di tab baru") { openInNewTab(link) }
            opt("Buka di latar belakang") { openInNewTab(link, false); snack("Dibuka di latar belakang") }
            opt("Salin tautan") { copyText(link); snack("Tautan disalin") }
            opt("Bagikan") { share(link) }
        }
        if (image != null) {
            opt("Buka gambar di tab baru") { openInNewTab(image) }
            opt("Simpan gambar") { download(cur, image, null, null, null) }
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(link ?: image)
            .setItems(labels.toTypedArray()) { _, i -> actions[i]() }
            .show()
    }

    private fun share(text: String) {
        val i = Intent(Intent.ACTION_SEND)
        i.type = "text/plain"
        i.putExtra(Intent.EXTRA_TEXT, text)
        startActivity(Intent.createChooser(i, null))
    }

    private fun copyText(text: String) {
        (getSystemService(CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("ModeSL", text))
    }

    private fun openExternal(u: Uri) {
        try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e: ActivityNotFoundException) { /* abaikan */ }
    }

    private fun download(t: Tab, url: String, ua: String?, cd: String?, mime: String?) {
        if (!url.startsWith("http")) { snack("Jenis unduhan ini belum didukung"); return }
        val name = URLUtil.guessFileName(url, cd, mime)
        if (route == Route.PROXY) { downloadViaProxy(t, url, ua, name); return }
        val run: () -> Unit = {
            try {
                val req = DownloadManager.Request(Uri.parse(url))
                req.setMimeType(mime)
                req.addRequestHeader("Cookie", cookieManagerFor(t).getCookie(url) ?: "")
                req.addRequestHeader("User-Agent", ua ?: baseUa)
                req.setTitle(name)
                req.setDescription(Uri.parse(url).host ?: url)
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                val id = (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
                storeFor(t).saveDownload(Store.DownloadItem(id.toString(), name, url, false))
                snack("Mengunduh $name")
            } catch (e: Exception) {
                snack("Gagal memulai unduhan: ${e.message ?: "kesalahan tidak diketahui"}")
            }
        }
        if (Build.VERSION.SDK_INT < 29 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
        ) {
            pendingDownload = run
            permLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        } else run()
    }

    /** DownloadManager tidak memakai proxy WebView, jadi unduhan lewat proxy dikerjakan sendiri agar IP tidak bocor. */
    private fun downloadViaProxy(
        t: Tab,
        url: String,
        ua: String?,
        name: String,
        existing: Store.DownloadItem? = null
    ) {
        val pu = Uri.parse(prefs.proxyUrl)
        val type = if (pu.scheme?.startsWith("socks") == true) Proxy.Type.SOCKS else Proxy.Type.HTTP
        val px = Proxy(type, InetSocketAddress.createUnresolved(pu.host ?: "127.0.0.1", pu.port))
        val cookie = cookieManagerFor(t).getCookie(url)
        val downloads = storeFor(t)
        val id = existing?.id ?: java.util.UUID.randomUUID().toString()
        val safeName = name.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[^A-Za-z0-9._ -]"), "_").ifBlank { "download" }
        val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: File(filesDir, "downloads")
        if (!dir.exists() && !dir.mkdirs()) {
            snack("Tidak dapat menyiapkan folder unduhan.")
            return
        }
        val part = existing?.path?.takeIf { it.isNotBlank() }?.let(::File)
            ?: File(dir, "$id-$safeName.part")
        val output = File(dir, "$id-$safeName")
        val record = existing?.copy(path = part.absolutePath, status = "queued")
            ?: Store.DownloadItem(id, safeName, url, true, part.absolutePath)
        if (!activeProxyDownloads.add(id)) {
            snack("Unduhan ini sedang berjalan.")
            return
        }
        downloads.saveDownload(record)
        snack(if (part.length() > 0) "Melanjutkan unduhan lewat proxy: $safeName" else "Mengunduh lewat proxy: $safeName")
        thread {
            var connection: HttpURLConnection? = null
            var progressRecord = record.copy(status = "downloading", downloaded = part.length())
            downloads.saveDownload(progressRecord)
            val msg = try {
                connection = URL(url).openConnection(px) as HttpURLConnection
                connection.connectTimeout = 20000
                connection.readTimeout = 30000
                connection.setRequestProperty("User-Agent", ua ?: baseUa)
                connection.setRequestProperty("Accept-Encoding", "identity")
                if (cookie != null) connection.setRequestProperty("Cookie", cookie)
                val existingBytes = part.length()
                if (existingBytes > 0) connection.setRequestProperty("Range", "bytes=$existingBytes-")
                val response = connection.responseCode
                if (response !in 200..299) throw java.io.IOException("HTTP $response")
                val append = existingBytes > 0 && response == HttpURLConnection.HTTP_PARTIAL
                if (append && connection.getHeaderField("Content-Range")?.startsWith("bytes $existingBytes-") != true) {
                    throw java.io.IOException("Server mengembalikan rentang byte yang tidak sesuai")
                }
                if (existingBytes > 0 && !append) part.delete()
                val startBytes = if (append) existingBytes else 0L
                val length = connection.contentLengthLong
                val total = if (length >= 0) startBytes + length else 0L
                var downloaded = startBytes
                var lastSavedAt = System.currentTimeMillis()
                connection.inputStream.buffered().use { input ->
                    java.io.FileOutputStream(part, append).buffered().use { outputStream ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            outputStream.write(buffer, 0, count)
                            downloaded += count
                            val now = System.currentTimeMillis()
                            if (downloaded - progressRecord.downloaded >= 512 * 1024 || now - lastSavedAt >= 750) {
                                progressRecord = progressRecord.copy(
                                    status = "downloading",
                                    downloaded = downloaded,
                                    total = total
                                )
                                downloads.saveDownload(progressRecord)
                                progressRecord = progressRecord.copy(downloaded = downloaded)
                                lastSavedAt = now
                            }
                        }
                    }
                }
                if (output.exists()) output.delete()
                if (!part.renameTo(output)) {
                    part.copyTo(output, overwrite = true)
                    if (!part.delete()) throw java.io.IOException("Gagal membersihkan file sementara")
                }
                downloads.saveDownload(
                    progressRecord.copy(
                        path = output.absolutePath,
                        status = "complete",
                        downloaded = output.length(),
                        total = if (total > 0) total else output.length()
                    )
                )
                "Unduhan selesai: $safeName"
            } catch (e: Exception) {
                downloads.saveDownload(
                    progressRecord.copy(
                        status = "paused",
                        downloaded = part.length(),
                        path = part.absolutePath
                    )
                )
                "Unduhan dijeda: ${e.message ?: "kesalahan jaringan"}. Ketuk daftar Unduhan untuk melanjutkan."
            } finally {
                connection?.disconnect()
                activeProxyDownloads.remove(id)
            }
            runOnUiThread { snack(msg) }
        }
    }

    // ============================================================ Markah & riwayat

    private fun showLibrary() {
        Sheet(this, "") {
            val seg = LinearLayout(act)
            seg.orientation = LinearLayout.HORIZONTAL
            listOf("Markah", "Riwayat", "Unduhan").forEachIndexed { idx, label ->
                val t = tv(label, 18f, if (libSection == idx) cAccent() else cSecondary(), libSection == idx)
                t.setPadding(0, dp(12), dp(28), dp(12))
                t.setOnClickListener { libSection = idx; refresh() }
                seg.addView(t)
            }
            box.addView(seg)
            if (libSection == 0) {
                val currentStore = storeFor(cur)
                val list = currentStore.bookmarks()
                if (list.isEmpty()) note("Belum ada markah.")
                list.forEach { b ->
                    item(b.title, null, b.url) { dismiss(); navigate(b.url) }
                    box.getChildAt(box.childCount - 1).setOnLongClickListener {
                        MaterialAlertDialogBuilder(act)
                            .setTitle(b.title)
                            .setItems(arrayOf(if (b.fav) "Keluarkan dari Favorit" else "Jadikan Favorit", "Hapus")) { _, i ->
                                if (i == 0) currentStore.addBookmark(b.title, b.url, !b.fav) else currentStore.removeBookmark(b.url)
                                refresh()
                            }.show()
                        true
                    }
                }
            } else if (libSection == 1) {
                val currentStore = storeFor(cur)
                val list = currentStore.visits()
                if (list.isEmpty()) note("Riwayat kosong.")
                list.take(100).forEach { v ->
                    item(v.title, null, v.url) { dismiss(); navigate(v.url) }
                    box.getChildAt(box.childCount - 1).setOnLongClickListener {
                        currentStore.removeVisit(v.url); refresh(); true
                    }
                }
                if (list.isNotEmpty()) item("Hapus semua riwayat") { currentStore.clearHistory(); refresh() }
            } else {
                val currentStore = storeFor(cur)
                item("Buka pengelola unduhan Android") {
                    dismiss()
                    openSystemDownloads()
                }
                item("Perbarui progres") {
                    dismiss()
                    showLibrary()
                }
                note("Unduhan langsung dapat dilanjutkan otomatis oleh Android. Unduhan lewat proxy bisa dilanjutkan dari file sementara.")
                val manager = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                val list = currentStore.downloads().asReversed()
                if (list.isEmpty()) note("Belum ada unduhan dari profil ini.")
                list.forEach { record ->
                    val summary = downloadSummary(record, manager)
                    item(record.name, summary, record.url) {
                        dismiss()
                        if (record.viaProxy) {
                            if (record.status == "complete") openProxyDownload(record)
                            else downloadViaProxy(cur, record.url, null, record.name, record)
                        } else {
                            val id = record.id.toLongOrNull()
                            val progress = id?.let { queryDownload(manager, it) }
                            when (progress?.status) {
                                DownloadManager.STATUS_SUCCESSFUL -> openSystemDownload(manager, id!!)
                                DownloadManager.STATUS_FAILED -> {
                                    currentStore.removeDownload(record.id)
                                    manager.remove(id!!)
                                    download(cur, record.url, null, null, null)
                                }
                                null -> {
                                    currentStore.removeDownload(record.id)
                                    download(cur, record.url, null, null, null)
                                }
                                else -> openSystemDownloads()
                            }
                        }
                    }
                    box.getChildAt(box.childCount - 1).setOnLongClickListener {
                        if (record.viaProxy && activeProxyDownloads.contains(record.id)) {
                            snack("Unduhan yang sedang berjalan tidak dapat dihapus.")
                        } else {
                            if (record.viaProxy) File(record.path).delete()
                            else record.id.toLongOrNull()?.let { manager.remove(it) }
                            currentStore.removeDownload(record.id)
                            refresh()
                        }
                        true
                    }
                }
            }
        }
    }

    private data class DownloadProgress(val status: Int, val downloaded: Long, val total: Long)

    private fun queryDownload(manager: DownloadManager, id: Long): DownloadProgress? {
        val cursor = manager.query(DownloadManager.Query().setFilterById(id)) ?: return null
        cursor.use {
            if (!it.moveToFirst()) return null
            return DownloadProgress(
                it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)),
                it.getLong(it.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)),
                it.getLong(it.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
            )
        }
    }

    private fun downloadSummary(download: Store.DownloadItem, manager: DownloadManager): String {
        if (download.viaProxy) {
            val percent = if (download.total > 0) "${(download.downloaded * 100 / download.total).coerceIn(0, 100)}%" else ""
            return when (download.status) {
                "complete" -> "Selesai · ${formatBytes(download.downloaded)}"
                "downloading" -> "Mengunduh lewat proxy · $percent ${formatBytes(download.downloaded)}"
                "paused" -> "Dijeda · $percent ${formatBytes(download.downloaded)} · ketuk untuk lanjut"
                else -> "Menunggu"
            }
        }
        val id = download.id.toLongOrNull() ?: return "Status tidak tersedia"
        val progress = queryDownload(manager, id) ?: return "Tidak ditemukan · ketuk untuk mencoba lagi"
        val percent = if (progress.total > 0) "${(progress.downloaded * 100 / progress.total).coerceIn(0, 100)}%" else ""
        return when (progress.status) {
            DownloadManager.STATUS_PENDING -> "Menunggu · $percent"
            DownloadManager.STATUS_RUNNING -> "Mengunduh · $percent ${formatBytes(progress.downloaded)}"
            DownloadManager.STATUS_PAUSED -> "Dijeda oleh Android · $percent"
            DownloadManager.STATUS_SUCCESSFUL -> "Selesai · ${formatBytes(if (progress.total > 0) progress.total else progress.downloaded)}"
            else -> "Gagal · ketuk untuk mencoba lagi"
        }
    }

    private fun formatBytes(bytes: Long): String = when {
        bytes >= 1024L * 1024 * 1024 -> String.format(Locale.ROOT, "%.1f GB", bytes / (1024.0 * 1024 * 1024))
        bytes >= 1024L * 1024 -> String.format(Locale.ROOT, "%.1f MB", bytes / (1024.0 * 1024))
        bytes >= 1024 -> String.format(Locale.ROOT, "%.0f KB", bytes / 1024.0)
        else -> "$bytes B"
    }

    private fun openSystemDownloads() {
        try {
            startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS))
        } catch (_: ActivityNotFoundException) {
            snack("Pengelola unduhan Android tidak tersedia di perangkat ini.")
        }
    }

    private fun openSystemDownload(manager: DownloadManager, id: Long) {
        val uri = manager.getUriForDownloadedFile(id)
        if (uri == null) {
            snack("File unduhan tidak ditemukan.")
            return
        }
        val type = manager.getMimeTypeForDownloadedFile(id) ?: "*/*"
        try {
            startActivity(
                Intent(Intent.ACTION_VIEW).setDataAndType(uri, type)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            )
        } catch (_: ActivityNotFoundException) {
            snack("Tidak ada aplikasi untuk membuka file ini.")
        }
    }

    private fun openProxyDownload(download: Store.DownloadItem) {
        val file = File(download.path)
        if (!file.isFile) {
            snack("File tidak ditemukan.")
            return
        }
        val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
        val type = URLConnection.guessContentTypeFromName(download.name) ?: "*/*"
        try {
            startActivity(
                Intent(Intent.ACTION_VIEW).setDataAndType(uri, type)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            )
        } catch (_: ActivityNotFoundException) {
            snack("Tidak ada aplikasi untuk membuka file ini.")
        }
    }

    // ============================================================ Ekstensi

    private fun showExtensions() {
        Sheet(this, "Ekstensi") {
            note("Ekstensi ModeSL berupa skrip pengguna (JavaScript) yang berjalan otomatis di situs yang cocok. Tahan untuk mengubah atau menghapus. Muat ulang halaman setelah mengubah.")
            scripts.all().forEach { s ->
                val sub = s.match + " · " + (if (s.atStart) "dijalankan awal" else "dijalankan akhir") +
                    (if (s.builtin) " · bawaan" else "")
                toggle(s.name, s.enabled, sub, onLong = {
                    if (!s.builtin) {
                        MaterialAlertDialogBuilder(act).setItems(arrayOf("Ubah", "Hapus")) { _, i ->
                            if (i == 0) editScript(s) { refresh() } else { scripts.delete(s.id); refresh() }
                        }.show()
                    }
                }) { on -> scripts.setEnabled(s, on) }
            }
            item("+ Tambah ekstensi baru") { editScript(null) { refresh() } }
            section("Cari ekstensi (gratis, Greasy Fork)")
            item("Cari berdasarkan kata kunci") {
                prompt("Cari ekstensi", "mis. dark mode, youtube, translate") { q ->
                    if (q.isNotBlank()) { dismiss(); searchExtensions(q.trim(), null) }
                }
            }
            if (::cur.isInitialized && !cur.isStart) {
                val h = Uri.parse(cur.url).host?.removePrefix("www.")
                if (h != null) item("Ekstensi untuk situs ini", h) { dismiss(); searchExtensions(null, h) }
            }
        }
    }

    // ---------- Pencarian ekstensi (Greasy Fork: gratis, skrip pengguna)

    private fun httpGet(url: String): String {
        fun open(proxy: java.net.Proxy?): String {
            val u = java.net.URL(url)
            val c = (if (proxy != null) u.openConnection(proxy) else u.openConnection()) as java.net.HttpURLConnection
            c.connectTimeout = 10000
            c.readTimeout = 15000
            c.setRequestProperty("User-Agent", baseUa)
            try {
                if (c.responseCode !in 200..299) throw java.io.IOException("HTTP " + c.responseCode)
                return c.inputStream.use { ins ->
                    val out = java.io.ByteArrayOutputStream()
                    val buf = ByteArray(8192)
                    var total = 0
                    var n = ins.read(buf)
                    while (n >= 0) {
                        total += n
                        if (total > 600_000) throw java.io.IOException("Terlalu besar")
                        out.write(buf, 0, n)
                        n = ins.read(buf)
                    }
                    out.toString("UTF-8")
                }
            } finally {
                c.disconnect()
            }
        }
        return try {
            open(null)
        } catch (e: Exception) {
            val pu = Uri.parse(prefs.proxyUrl)
            val h = pu.host
            val port = pu.port
            if (h == null || port <= 0) throw e
            val type = if ((pu.scheme ?: "").startsWith("socks")) java.net.Proxy.Type.SOCKS else java.net.Proxy.Type.HTTP
            open(java.net.Proxy(type, InetSocketAddress(h, port)))
        }
    }

    private data class ExtHit(val id: String, val name: String, val desc: String, val installs: Long, val codeUrl: String)

    private fun searchExtensions(query: String?, site: String?) {
        snack("Mencari ekstensi…")
        thread {
            val result = runCatching {
                val url = if (site != null) "https://greasyfork.org/en/scripts/by-site/" + Uri.encode(site) + ".json"
                else "https://greasyfork.org/en/scripts.json?sort=total_installs&q=" + Uri.encode(query ?: "")
                val arr = org.json.JSONArray(httpGet(url))
                val hits = ArrayList<ExtHit>()
                for (i in 0 until minOf(arr.length(), 25)) {
                    val o = arr.getJSONObject(i)
                    val cu = o.optString("code_url")
                    if (!cu.startsWith("https://greasyfork.org/") && !cu.startsWith("https://update.greasyfork.org/")) continue
                    hits.add(ExtHit(o.optString("id"), o.optString("name"), o.optString("description"),
                        o.optLong("total_installs"), cu))
                }
                hits
            }
            runOnUiThread {
                val hits = result.getOrNull()
                if (hits == null) {
                    snack("Gagal mencari. Periksa koneksi atau proxy.")
                } else {
                    Sheet(this, if (site != null) "Ekstensi untuk $site" else "Hasil: $query") {
                        note("Skrip pengguna pihak ketiga dari greasyfork.org. Hanya skrip tanpa API GM_* yang pasti berfungsi di ModeSL.")
                        if (hits.isEmpty()) note("Tidak ada hasil.")
                        hits.forEach { h ->
                            item(h.name, null, "${h.installs} pemasang · " + h.desc.take(90)) { installExtension(h) }
                        }
                    }
                }
            }
        }
    }

    private fun installExtension(h: ExtHit) {
        snack("Mengunduh ekstensi…")
        thread {
            val code = runCatching { httpGet(h.codeUrl) }.getOrNull()
            runOnUiThread {
                if (code == null) { snack("Gagal mengunduh ekstensi"); return@runOnUiThread }
                val head = code.substringAfter("// ==UserScript==", "").substringBefore("// ==/UserScript==")
                val meta = Regex("^//\\s*@(\\S+)\\s+(.*)$", RegexOption.MULTILINE).findAll(head)
                    .map { it.groupValues[1] to it.groupValues[2].trim() }.toList()
                val name = meta.firstOrNull { it.first == "name" }?.second ?: h.name
                val atStart = meta.any { it.first == "run-at" && it.second == "document-start" }
                val patterns = meta.filter { it.first == "match" || it.first == "include" }.map { it.second }
                val hostRe = Regex("^(\\*\\.)?[a-z0-9.-]+$")
                val hosts = patterns.mapNotNull { p0 ->
                    var p = p0.lowercase().removePrefix("*://").removePrefix("https://").removePrefix("http://")
                    if (p == "*" || p == "*/*") return@mapNotNull "*"
                    p = p.substringBefore('/').substringBefore(':').trimEnd('*')
                    if (p.isNotEmpty() && hostRe.matches(p)) p else null
                }.distinct()
                if (patterns.isNotEmpty() && hosts.isEmpty()) {
                    snack("Pola situs skrip ini tidak didukung")
                    return@runOnUiThread
                }
                val warns = ArrayList<String>()
                if (Regex("\\bGM_|\\bGM\\.|unsafeWindow").containsMatchIn(code)) warns.add("Memakai API GM_* atau unsafeWindow yang belum didukung; kemungkinan tidak berfungsi.")
                if (meta.any { it.first == "require" }) warns.add("Membutuhkan pustaka luar (@require) yang tidak dimuat.")
                val where = hosts.ifEmpty { listOf("*") }.joinToString(", ")
                val msg = "Berjalan di: " + where + "\n\nSkrip pihak ketiga akan berjalan di halaman situs tersebut. Pasang hanya yang Anda percayai." +
                    (if (warns.isEmpty()) "\n\nTidak terdeteksi API yang tidak didukung." else "\n\nPeringatan:\n- " + warns.joinToString("\n- "))
                MaterialAlertDialogBuilder(this).setTitle(name).setMessage(msg)
                    .setPositiveButton("Pasang") { _, _ ->
                        scripts.save(UserScript("g_" + h.id, name, hosts.ifEmpty { listOf("*") }.joinToString(","), code, true, atStart, false))
                        snack("Terpasang. Muat ulang halaman.")
                    }
                    .setNegativeButton("Batal", null).show()
            }
        }
    }

    // ---------- Mode Pengembang (dikunci PIN lokal)

    private var suUnlocked = false
    private val reqLog = ArrayDeque<String>()
    private var proxyAllBeforeSuperUser: Boolean? = null

    private fun logRequest(r: WebResourceRequest) {
        synchronized(reqLog) {
            reqLog.addLast(r.method + " " + (r.url.host ?: "") + (r.url.path ?: "").take(60))
            while (reqLog.size > 80) reqLog.removeFirst()
        }
    }

    private fun pinHash(pin: String, salt: String): String =
        java.security.MessageDigest.getInstance("SHA-256").digest((salt + pin).toByteArray())
            .joinToString("") { "%02x".format(it) }

    private fun profileList(): List<BrowserProfile> {
        val saved = runCatching {
            val array = org.json.JSONArray(prefs.suProfiles)
            List(array.length()) { index ->
                val item = array.getJSONObject(index)
                BrowserProfile(item.getString("id"), item.getString("name"))
            }
        }.getOrDefault(emptyList())
        if (saved.isNotEmpty()) return saved
        val initial = listOf(BrowserProfile(DEFAULT_SUPER_USER_PROFILE, "Super User"))
        saveProfileList(initial)
        return initial
    }

    private fun saveProfileList(profiles: List<BrowserProfile>) {
        val array = org.json.JSONArray()
        profiles.forEach { array.put(JSONObject().put("id", it.id).put("name", it.name)) }
        prefs.suProfiles = array.toString()
    }

    private fun chooseSuperUserProfile() {
        val profiles = profileList()
        val options = profiles.map { it.name } + "＋ Tambah profil"
        MaterialAlertDialogBuilder(this)
            .setTitle("Pilih profil browser")
            .setItems(options.toTypedArray()) { _, index ->
                if (index < profiles.size) enterSuperUser(profiles[index])
                else prompt("Tambah profil browser", "Nama profil") { name ->
                    if (name.isBlank()) return@prompt
                    if (profiles.any { it.name.equals(name, ignoreCase = true) }) {
                        snack("Nama profil sudah digunakan")
                        return@prompt
                    }
                    val profile = BrowserProfile(
                        "modesl-" + java.util.UUID.randomUUID().toString().replace("-", ""),
                        name
                    )
                    saveProfileList(profiles + profile)
                    enterSuperUser(profile)
                }
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    private fun setPin(after: () -> Unit) {
        prompt("Buat PIN Super User", "Minimal 4 angka", "", "PIN hanya disimpan di perangkat ini, dalam bentuk hash.") { v ->
            if (v.length < 4 || !v.all { it.isDigit() }) { snack("PIN minimal 4 angka"); return@prompt }
            val salt = java.util.UUID.randomUUID().toString()
            prefs.suPin = salt + ":" + pinHash(v, salt)
            suUnlocked = true
            after()
        }
    }

    private fun openDev() {
        if (suUnlocked) { showDev(); return }
        if (prefs.suPin.isEmpty()) { setPin { chooseSuperUserProfile() }; return }
        prompt("PIN Super User", "PIN", "") { v ->
            val salt = prefs.suPin.substringBefore(':')
            if (pinHash(v, salt) == prefs.suPin.substringAfter(':')) { suUnlocked = true; chooseSuperUserProfile() }
            else snack("PIN salah")
        }
    }

    private fun enterSuperUser(profile: BrowserProfile) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            snack("Profil terisolasi perlu Android System WebView versi terbaru.")
            return
        }
        val strict = prefs.suStrictProxy
        val proxyUri = Uri.parse(prefs.proxyUrl)
        val proxyConfigured = WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE) &&
            proxyUri.scheme in setOf("socks5", "socks4", "http", "https") &&
            !proxyUri.host.isNullOrBlank() && proxyUri.port in 1..65535
        if (strict && !proxyConfigured) {
            snack("Mode wajib proxy aktif, tetapi alamat proxy belum valid atau WebView tidak mendukung proxy.")
            return
        }

        fun launchProfile(viaProxy: Boolean, message: String) {
            val tab = tabs.firstOrNull { it.profileId == profile.id } ?: newTab(profile = profile)
            if (proxyAllBeforeSuperUser == null) {
                proxyAllBeforeSuperUser = prefs.proxyAll
                prefs.suProxyRestore = if (prefs.proxyAll) "1" else "0"
            }
            // Pengaturan "Semua situs lewat proxy" milik pengguna tetap dihormati.
            prefs.proxyAll = viaProxy || proxyAllBeforeSuperUser == true
            withRoute(if (prefs.proxyAll) Route.PROXY else Route.DIRECT) {
                selectTab(tab)
                snack(message)
                if (viaProxy) checkProxyEgress()
            }
        }

        when {
            strict -> launchProfile(true, "Profil ${profile.name} aktif; wajib lewat proxy.")
            !proxyConfigured -> launchProfile(false, "Profil ${profile.name} aktif tanpa proxy: IP asli Anda tidak disamarkan.")
            else -> reachable(prefs.proxyUrl) { ok ->
                if (ok) launchProfile(true, "Profil ${profile.name} aktif; browser memakai proxy.")
                else launchProfile(false, "Proxy tidak terjangkau. Profil ${profile.name} berjalan langsung (IP asli tidak disamarkan).")
            }
        }
    }

    private fun exitSuperUser() {
        suUnlocked = false
        tabs.filter { it.isSuperUser }.toList().forEach(::closeTab)
        val regularTab = tabs.firstOrNull { !it.isSuperUser } ?: newTab(profile = null)
        selectTab(regularTab)
        proxyAllBeforeSuperUser?.let { previous ->
            prefs.proxyAll = previous
            prefs.suProxyRestore = ""
            proxyAllBeforeSuperUser = null
            withRoute(router.routeFor(Uri.parse(regularTab.url).host)) {
                if (!regularTab.isStart && regularTab.url.isNotEmpty()) go(regularTab, regularTab.url)
            }
        }
    }

    private fun checkProxyEgress() {
        val proxyUri = Uri.parse(prefs.proxyUrl)
        val host = proxyUri.host
        val port = proxyUri.port
        if (host.isNullOrBlank() || port !in 1..65535) {
            snack("Atur alamat proxy Jakarta yang valid terlebih dahulu.")
            return
        }
        val proxyType = if (proxyUri.scheme?.startsWith("socks") == true) Proxy.Type.SOCKS else Proxy.Type.HTTP
        val proxy = Proxy(proxyType, InetSocketAddress.createUnresolved(host, port))
        snack("Memeriksa IP keluar melalui proxy…")
        thread {
            val result = try {
                val connection = URL(IP_GEOLOCATION_URL).openConnection(proxy) as HttpURLConnection
                connection.connectTimeout = 8000
                connection.readTimeout = 10000
                try {
                    if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                        throw java.io.IOException("HTTP ${connection.responseCode}")
                    }
                    val json = connection.inputStream.bufferedReader().use { JSONObject(it.readText()) }
                    val ip = json.optString("ip")
                    val city = json.optString("city")
                    val region = json.optString("region")
                    val country = json.optString("country_name")
                    if (ip.isBlank()) throw java.io.IOException("Layanan tidak mengembalikan IP")
                    val location = listOf(city, region, country).filter { it.isNotBlank() }.distinct().joinToString(", ")
                    if (city.contains("Jakarta", ignoreCase = true) ||
                        region.contains("Jakarta", ignoreCase = true)) {
                        "IP keluar $ip · $location (terdeteksi Jakarta)"
                    } else {
                        "IP keluar $ip · ${location.ifBlank { "lokasi tidak diketahui" }} (bukan Jakarta)"
                    }
                } finally {
                    connection.disconnect()
                }
            } catch (e: Exception) {
                "Pemeriksaan IP gagal melalui proxy: ${e.message ?: "koneksi tidak tersedia"}"
            }
            runOnUiThread { snack(result) }
        }
    }

    private fun showDev() {
        Sheet(this, "Super User") {
            note("Mode Super User memakai profil web terpisah, bukan akses root/OS. Ketersediaan situs tetap bergantung pada WebView dan kebijakan situs.")
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                item("Pilih / tambah profil", "${profileList().size} profil") { dismiss(); chooseSuperUserProfile() }
            }
            section("Identitas peramban")
            val uaNames = listOf("Bawaan (Android)", "Desktop Windows (Chrome)", "iPhone (Safari)")
            item("User-Agent", uaNames[prefs.uaMode.coerceIn(0, 2)], "Yang dilaporkan ke situs. Chrome memakai kode yang sama untuk Windows 10 dan 11.") {
                choose("User-Agent", uaNames, prefs.uaMode) { i ->
                    prefs.uaMode = i
                    tabs.forEach { t -> t.web.settings.userAgentString = if (t.desktop) (if (i == 1) WIN_UA else DESKTOP_UA) else uaFor() }
                    refresh()
                }
            }
            section("Jaringan")
            val presets = listOf(
                "Orbot (Tor)" to "socks5://127.0.0.1:9050",
                "Cloudflare WARP (mode proxy)" to "socks5://127.0.0.1:40000",
                "Clash / V2Ray lokal" to "socks5://127.0.0.1:7890"
            )
            item("Preset proxy", prefs.proxyUrl) {
                choose("Preset proxy", presets.map { it.first }, presets.indexOfFirst { it.second == prefs.proxyUrl }) { i ->
                    prefs.proxyUrl = presets[i].second
                    if (route == Route.PROXY) { route = Route.DIRECT; withRoute(Route.PROXY) { } }
                    if (cur.isSuperUser) checkProxyEgress()
                    refresh()
                }
            }
            item("Alamat proxy kustom") { editProxy { refresh(); if (cur.isSuperUser) checkProxyEgress() } }
            toggle(
                "Wajib lewat proxy",
                prefs.suStrictProxy,
                "Aktif: halaman tidak dimuat bila proxy mati (IP asli tidak bocor). Nonaktif: bila proxy tidak tersedia, Super User otomatis memakai koneksi langsung."
            ) { prefs.suStrictProxy = it }
            item(
                "Periksa IP keluar",
                null,
                "Otomatis melalui proxy saat profil dibuka. ipapi.co menerima permintaan IP/lokasi melalui proxy."
            ) { checkProxyEgress() }
            toggle("Nonaktifkan cache", prefs.noCache, "Selalu ambil ulang dari jaringan") {
                prefs.noCache = it
                tabs.forEach { t -> t.web.settings.cacheMode = if (it) WebSettings.LOAD_NO_CACHE else WebSettings.LOAD_DEFAULT }
            }
            section("Pemeriksaan")
            toggle("Debug WebView lewat USB", prefs.debugWeb, "Buka chrome://inspect di komputer. Matikan bila tidak dipakai.") {
                prefs.debugWeb = it
                WebView.setWebContentsDebuggingEnabled(it)
            }
            item("Catatan permintaan", null, "Aktif saat Debug WebView menyala. Hanya di memori, tidak disimpan.") {
                dismiss()
                val lines = synchronized(reqLog) { reqLog.toList().asReversed() }
                Sheet(this@MainActivity, "Catatan permintaan") {
                    if (lines.isEmpty()) note("Kosong. Nyalakan Debug WebView lalu buka halaman.")
                    lines.forEach { note(it) }
                }
            }
            section("Keamanan")
            item("Ubah PIN") { dismiss(); setPin { showDev() } }
            item("Kunci sekarang") { dismiss(); exitSuperUser() }
        }
    }

    private fun editScript(old: UserScript?, onDone: () -> Unit) {
        val col = LinearLayout(this)
        col.orientation = LinearLayout.VERTICAL
        col.setPadding(dp(20), dp(8), dp(20), 0)
        val name = EditText(this)
        name.hint = "Nama ekstensi"
        name.setText(old?.name ?: "")
        name.setSingleLine()
        val match = EditText(this)
        match.hint = "Situs: example.com, *.contoh.id, atau *"
        match.setText(old?.match ?: "*")
        match.setSingleLine()
        val code = EditText(this)
        code.hint = "Kode JavaScript"
        code.setText(old?.code ?: "")
        code.minLines = 6
        code.gravity = Gravity.TOP
        code.typeface = Typeface.MONOSPACE
        code.textSize = 13f
        code.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        val early = CheckBox(this)
        early.text = "Jalankan lebih awal (saat halaman mulai tampil)"
        early.isChecked = old?.atStart ?: false
        col.addView(name)
        col.addView(match)
        col.addView(code)
        col.addView(early)
        val sv = ScrollView(this)
        sv.addView(col)
        MaterialAlertDialogBuilder(this)
            .setTitle(if (old == null) "Ekstensi baru" else "Ubah ekstensi")
            .setView(sv)
            .setPositiveButton("Simpan") { _, _ ->
                val s = UserScript(
                    old?.id ?: ("u_" + System.currentTimeMillis()),
                    name.text.toString().trim().ifEmpty { "Tanpa nama" },
                    match.text.toString().trim().ifEmpty { "*" },
                    code.text.toString(),
                    old?.enabled ?: true,
                    early.isChecked,
                    false
                )
                scripts.save(s)
                onDone()
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    // ============================================================ Pengaturan

    private fun showSettings() {
        Sheet(this, "Pengaturan") {
            section("Umum")
            item("Mesin pencari", ENGINES[prefs.searchEngine.coerceIn(0, ENGINES.size - 1)].first) {
                choose("Mesin pencari", ENGINES.map { it.first }, prefs.searchEngine) { prefs.searchEngine = it; refresh() }
            }

            section("Akses otomatis")
            toggle("Buka situs terblokir otomatis", prefs.autoRoute,
                "Bila situs gagal dimuat langsung, ModeSL mencoba lewat proxy lalu mengingatnya.") { prefs.autoRoute = it }
            item("Alamat proxy", prefs.proxyUrl) { editProxy { refresh() } }
            item("Tes koneksi proxy") {
                reachable(prefs.proxyUrl) { ok -> snack(if (ok) "Proxy aktif dan terjangkau" else "Proxy tidak terjangkau. Jalankan Orbot atau aplikasi proxy Anda.") }
            }
            item("Aturan situs", "${router.entries().size}") { dismiss(); showRules() }
            toggle("Semua situs lewat proxy", prefs.proxyAll, "Mode Samar IP. Bila proxy mati, halaman tidak dimuat.") { on ->
                val locked = cur.isSuperUser && prefs.suStrictProxy
                prefs.proxyAll = if (locked) true else on
                if (locked && !on) snack("Mode wajib proxy aktif. Matikan di menu Super User → Jaringan.")
                if (!cur.isStart) { cur.retried = false; go(cur, cur.url) }
            }

            section("Privasi")
            toggle("Blokir iklan dan pelacak", prefs.adBlock, "${AdBlocker.blockedCount.get()} diblokir sesi ini") {
                prefs.adBlock = it; adBlockOn = it
                tabs.forEach { tab ->
                    syncAdBlocker(tab)
                    injectAdBlocker(tab)
                }
            }
            item("Perbarui daftar blokir") { updateList() }
            toggle("Hanya HTTPS", prefs.httpsOnly, "Naikkan http:// ke https:// otomatis") { prefs.httpsOnly = it }
            toggle("Kirim sinyal Jangan Lacak", prefs.sendDnt) { prefs.sendDnt = it }
            toggle(
                "Autofill penyedia sandi Android",
                prefs.systemAutofill,
                "Gunakan penyedia autofill sistem; ModeSL tidak menyimpan sandi."
            ) {
                prefs.systemAutofill = it
                tabs.forEach { tab ->
                    tab.web.importantForAutofill = if (it) {
                        View.IMPORTANT_FOR_AUTOFILL_YES
                    } else {
                        View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
                    }
                }
            }
            item("Pilih penyedia sandi Android") {
                try {
                    startActivity(Intent(Settings.ACTION_SETTINGS))
                } catch (_: ActivityNotFoundException) {
                    snack("Pengaturan autofill tidak tersedia di perangkat ini.")
                }
            }
            toggle("Penelusuran Aman Google", prefs.safeBrowsing,
                "Peringatan situs berbahaya, tetapi alamat situs dicek ke server Google. Mati = tidak ada data keluar.") {
                prefs.safeBrowsing = it
                tabs.forEach { t -> applySafety(t.web) }
            }
            toggle("Hapus data saat keluar", prefs.clearOnExit, "Riwayat, cookie, dan cache dihapus saat aplikasi ditutup") { prefs.clearOnExit = it }
            item("Hapus data penelusuran") {
                MaterialAlertDialogBuilder(act).setTitle("Hapus data penelusuran?")
                    .setMessage("Riwayat, cookie, cache, dan data situs akan dihapus.")
                    .setPositiveButton("Hapus") { _, _ -> clearAll(); snack("Data penelusuran dihapus") }
                    .setNegativeButton("Batal", null).show()
            }

            section("Performa")
            toggle("Hemat RAM", prefs.ramSaver,
                "Bersihkan cache saat memori hampir habis. Tab di latar belakang tetap aktif.") { prefs.ramSaver = it }

            section("Aksesibilitas")
            textSizeRow()
            toggle("Izinkan zoom di semua situs", prefs.forceZoom, "Mengabaikan situs yang mengunci zoom") { prefs.forceZoom = it }
            toggle("Kontras tinggi", prefs.highContrast, "Teks lebih tajam, tautan bergaris bawah") { prefs.highContrast = it }
            toggle("Jarak teks lega", prefs.looseText, "Spasi huruf, kata, dan baris lebih longgar") { prefs.looseText = it }
            item("Bacakan halaman", null, "Teks halaman dibacakan oleh mesin suara perangkat") { dismiss(); toggleSpeak() }

            section("Ekstensi")
            item("Kelola ekstensi") { dismiss(); showExtensions() }

            section("Pengembang")
            item("Mode Pengembang (Super User)", null, "Dikunci PIN di perangkat ini") { dismiss(); openDev() }

            section("Tentang")
            item("Periksa pembaruan aplikasi") { dismiss(); checkForAppUpdate() }
            item("ModeSL by Reka", "2.1.0") { }
        }
    }

    private fun checkForAppUpdate() {
        snack("Memeriksa pembaruan ModeSL…")
        thread {
            var message: String? = null
            var apk: File? = null
            try {
                val release = AppUpdater.latestRelease()
                val installedVersion = packageManager.getPackageInfo(packageName, 0).versionName ?: "0"
                if (!AppUpdater.isNewerTag(release.tag, installedVersion)) {
                    message = "ModeSL sudah menggunakan versi terbaru."
                } else {
                    apk = AppUpdater.downloadAndValidate(this, release)
                }
            } catch (e: Exception) {
                message = e.message ?: "Pemeriksaan pembaruan gagal."
            }
            runOnUiThread {
                if (apk != null) requestUpdateInstall(apk!!)
                else snack(message ?: "Pemeriksaan pembaruan gagal.")
            }
        }
    }

    private fun requestUpdateInstall(apk: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingUpdateApk = apk
            try {
                installSourceLauncher.launch(
                    Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:$packageName")
                    )
                )
            } catch (e: ActivityNotFoundException) {
                pendingUpdateApk = null
                snack("Aktifkan izin memasang aplikasi dari sumber ini di Pengaturan Android.")
            }
            return
        }
        launchUpdateInstaller(apk)
    }

    private fun launchUpdateInstaller(apk: File) {
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.files", apk)
            startActivity(
                Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            )
        } catch (e: ActivityNotFoundException) {
            snack("Penginstal paket Android tidak tersedia.")
        } catch (e: IllegalArgumentException) {
            snack("File pembaruan tidak dapat dibagikan dengan aman.")
        } catch (e: SecurityException) {
            snack("Android menolak membuka penginstal. Periksa izin pemasangan aplikasi.")
        }
    }

    private fun editProxy(after: () -> Unit) {
        prompt(
            "Alamat proxy", "socks5://127.0.0.1:9050", prefs.proxyUrl,
            "Contoh: Orbot socks5://127.0.0.1:9050 · Cloudflare WARP (mode proxy) socks5://127.0.0.1:40000 · V2Ray atau Clash socks5://127.0.0.1:10808. Skema: socks5, socks4, http, https."
        ) { v ->
            val u = Uri.parse(v)
            val scheme = u.scheme ?: ""
            if (scheme in setOf("socks5", "socks4", "http", "https") && u.host != null && u.port > 0) {
                prefs.proxyUrl = v
                if (route == Route.PROXY) { route = Route.DIRECT; withRoute(Route.PROXY) { } }
                snack("Tersimpan")
                after()
            } else {
                snack("Format tidak valid. Contoh: socks5://127.0.0.1:9050")
            }
        }
    }

    private fun showRules() {
        Sheet(this, "Aturan situs") {
            note("Otomatis: langsung dulu, proxy bila diblokir. Ketuk untuk mengubah. Aturan bertanda (dipelajari) dibuat ModeSL sendiri.")
            val list = router.entries()
            if (list.isEmpty()) note("Belum ada aturan.")
            list.forEach { e ->
                item(e.host, modeLabel(e.mode), if (e.learned) "dipelajari otomatis" else null) {
                    choose(e.host, listOf("Otomatis (hapus aturan)", "Selalu lewat proxy", "Selalu langsung"),
                        if (e.learned) 0 else e.mode.ordinal) { i ->
                        router.setMode(e.host, Mode.values()[i])
                        refresh()
                    }
                }
            }
            item("+ Tambah aturan") {
                prompt("Situs", "contoh.com") { h ->
                    if (h.isNotEmpty()) {
                        val host = Uri.parse(if (h.contains("://")) h else "https://$h").host ?: h
                        router.setMode(host, Mode.PROXY)
                        refresh()
                    }
                }
            }
        }
    }

    private fun updateList() {
        snack("Mengunduh daftar blokir…")
        thread {
            val msg = try {
                "Daftar diperbarui: ${AdBlocker.update(applicationContext)} domain"
            } catch (e: Exception) {
                "Gagal memperbarui daftar. Periksa koneksi."
            }
            runOnUiThread { snack(msg) }
        }
    }

    private fun clearAll() {
        tabs.forEach { it.web.clearCache(true); it.web.clearHistory() }
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        WebStorage.getInstance().deleteAllData()
        store.clearHistory()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            profileList().forEach { browserProfile ->
                Store(this, "modesl_profile_${browserProfile.id}").clearHistory()
                ProfileStore.getInstance().getProfile(browserProfile.id)?.let { profile ->
                    profile.cookieManager.removeAllCookies(null)
                    profile.webStorage.deleteAllData()
                }
            }
        }
    }

    private fun snack(msg: String) {
        Snackbar.make(root, msg, Snackbar.LENGTH_LONG).show()
    }

    companion object {
        private const val DEFAULT_SUPER_USER_PROFILE = "modesl-superuser"
        private const val IP_GEOLOCATION_URL = "https://ipapi.co/json/"

        private val ENGINES = listOf(
            "DuckDuckGo" to "https://duckduckgo.com/?q=",
            "Google" to "https://www.google.com/search?q=",
            "Bing" to "https://www.bing.com/search?q=",
            "Brave" to "https://search.brave.com/search?q=",
            "Ecosia" to "https://www.ecosia.org/search?q="
        )
        private const val WIN_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        private const val IOS_UA =
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
        private const val DESKTOP_UA =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

        private const val RTC_JS =
            "(function(){['RTCPeerConnection','webkitRTCPeerConnection','mozRTCPeerConnection','RTCDataChannel']" +
            ".forEach(function(k){try{Object.defineProperty(window,k,{value:undefined,writable:false,configurable:false});}catch(e){}});" +
            "try{if(navigator.mediaDevices){navigator.mediaDevices.getUserMedia=undefined;}}catch(e){}})();"

        private const val READER_JS =
            "(function(){var best=null,max=0,els=document.querySelectorAll('article,main,section,div');" +
            "for(var i=0;i<els.length;i++){var el=els[i],n=0,ch=el.children;" +
            "for(var j=0;j<ch.length;j++){if(ch[j].tagName==='P')n+=(ch[j].innerText||'').length;}" +
            "if(n>max){max=n;best=el;}}" +
            "if(!best||max<200)return 'NO';" +
            "var c=best.cloneNode(true);" +
            "['script','style','iframe','nav','aside','form','button','noscript','svg','footer'].forEach(function(t){" +
            "var x=c.querySelectorAll(t);for(var k=0;k<x.length;k++)x[k].remove();});" +
            "var t=document.title.replace(/</g,'&lt;');" +
            "document.head.innerHTML='<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>" +
            "body{background:#111;color:#ddd;font:20px/1.7 Georgia,serif;margin:0}" +
            "#mlr{max-width:42em;margin:auto;padding:24px 18px}img{max-width:100%;height:auto}" +
            "a{color:#5aa9ff}h1{font:700 1.6em/1.3 sans-serif}</style>';" +
            "document.body.removeAttribute('style');document.body.className='';" +
            "document.body.innerHTML='<div id=\"mlr\"><h1>'+t+'</h1></div>';" +
            "document.getElementById('mlr').appendChild(c);window.scrollTo(0,0);return 'OK';})();"
    }
}
