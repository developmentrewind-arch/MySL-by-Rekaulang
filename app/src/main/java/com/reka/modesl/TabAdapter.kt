package com.reka.modesl

import android.net.Uri
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.card.MaterialCardView

class TabAdapter(
    private val tabs: List<Tab>,
    private val current: () -> Tab?,
    private val onPick: (Tab) -> Unit,
    private val onClose: (Tab) -> Unit
) : RecyclerView.Adapter<TabAdapter.VH>() {

    class VH(v: View) : RecyclerView.ViewHolder(v) {
        val card: MaterialCardView = v.findViewById(R.id.card)
        val title: TextView = v.findViewById(R.id.t_title)
        val host: TextView = v.findViewById(R.id.t_host)
        val thumb: ImageView = v.findViewById(R.id.t_thumb)
        val close: ImageButton = v.findViewById(R.id.t_close)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH =
        VH(LayoutInflater.from(parent.context).inflate(R.layout.item_tab, parent, false))

    override fun getItemCount(): Int = tabs.size

    override fun onBindViewHolder(h: VH, position: Int) {
        val t = tabs[position]
        val hostName = (Uri.parse(t.url).host ?: "").removePrefix("www.")
        h.title.text = when {
            t.isStart && t.isSuperUser -> "Halaman Awal · ${t.profileLabel ?: "Profil"}"
            t.isStart -> "Halaman Awal"
            t.title.isNotEmpty() -> t.title
            hostName.isNotEmpty() -> hostName
            else -> "Tab"
        }
        h.host.text = when {
            t.isSuperUser && t.isStart -> t.profileLabel ?: "Profil terpisah"
            t.isStart -> "Favorit"
            else -> hostName
        }
        h.thumb.setImageBitmap(t.thumb)
        h.thumb.visibility = if (t.thumb == null) View.GONE else View.VISIBLE
        h.card.strokeWidth = if (t === current()) (3 * h.card.resources.displayMetrics.density).toInt() else 0
        h.card.setOnClickListener { onPick(t) }
        h.close.setOnClickListener { onClose(t) }
    }
}
