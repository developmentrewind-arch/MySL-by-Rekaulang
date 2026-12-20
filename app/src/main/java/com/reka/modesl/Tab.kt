package com.reka.modesl

import android.graphics.Bitmap
import android.webkit.WebView
import androidx.webkit.ScriptHandler

class Tab(val web: WebView, val isSuperUser: Boolean = false) {
    var title = ""
    var url = ""
    var thumb: Bitmap? = null
    var isStart = true
    var loaded = false
    var loading = false
    var desktop = false
    var retried = false
    var pendingUrl: String? = null
    var errorUrl: String? = null
    var rtc: ScriptHandler? = null
    var adBlockScript: ScriptHandler? = null
    var watchdog: Runnable? = null

    val isError: Boolean get() = errorUrl != null
}
