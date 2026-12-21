package com.reka.modesl

import android.app.Activity
import android.content.Context
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.widget.NestedScrollView
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.materialswitch.MaterialSwitch

fun Context.dp(v: Int): Int = (v * resources.displayMetrics.density + 0.5f).toInt()
fun Context.cLabel(): Int = ContextCompat.getColor(this, R.color.label)
fun Context.cSecondary(): Int = ContextCompat.getColor(this, R.color.secondary)
fun Context.cAccent(): Int = ContextCompat.getColor(this, R.color.accent)

fun Context.tv(text: String, sp: Float, color: Int, bold: Boolean = false): TextView {
    val t = TextView(this)
    t.text = text
    t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    t.setTextColor(color)
    if (bold) t.typeface = Typeface.DEFAULT_BOLD
    return t
}

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** Dialog satu kolom isian. */
fun Activity.prompt(title: String, hint: String, initial: String = "", message: String? = null, onOk: (String) -> Unit) {
    val input = EditText(this)
    input.setText(initial)
    input.hint = hint
    input.setSingleLine()
    val box = FrameLayout(this)
    box.setPadding(dp(20), dp(8), dp(20), 0)
    box.addView(input)
    val b = MaterialAlertDialogBuilder(this).setTitle(title).setView(box)
    if (message != null) b.setMessage(message)
    b.setPositiveButton(android.R.string.ok) { _, _ -> onOk(input.text.toString().trim()) }
        .setNegativeButton(android.R.string.cancel, null)
        .show()
}

/** Dialog pilihan tunggal. */
fun Activity.choose(title: String, options: List<String>, checked: Int, onPick: (Int) -> Unit) {
    MaterialAlertDialogBuilder(this)
        .setTitle(title)
        .setSingleChoiceItems(options.toTypedArray(), checked) { d, i -> d.dismiss(); onPick(i) }
        .setNegativeButton("Batal", null)
        .show()
}

/** Lembar bawah ala iOS. Isinya dibangun ulang tiap refresh() dipanggil. */
class Sheet(val act: Activity, private val title: String, private val build: Sheet.() -> Unit) {
    val dialog = BottomSheetDialog(act)
    val box = LinearLayout(act)

    init {
        box.orientation = LinearLayout.VERTICAL
        box.setPadding(act.dp(20), act.dp(4), act.dp(20), act.dp(32))
        val sv = NestedScrollView(act)
        sv.addView(box)
        dialog.setContentView(sv)
        refresh()
        dialog.setOnShowListener {
            dialog.behavior.state = BottomSheetBehavior.STATE_EXPANDED
            dialog.behavior.skipCollapsed = true
        }
        dialog.show()
    }

    fun refresh() {
        box.removeAllViews()
        if (title.isNotEmpty()) {
            val h = act.tv(title, 20f, act.cLabel(), true)
            h.setPadding(0, act.dp(12), 0, act.dp(8))
            box.addView(h)
        }
        build(this)
    }

    fun dismiss() = dialog.dismiss()
}

private fun Sheet.ripple(v: View) {
    val tv = TypedValue()
    act.theme.resolveAttribute(android.R.attr.selectableItemBackground, tv, true)
    v.setBackgroundResource(tv.resourceId)
}

fun Sheet.section(text: String) {
    val t = act.tv(text, 13f, act.cSecondary(), true)
    t.setPadding(0, act.dp(18), 0, act.dp(4))
    box.addView(t)
}

fun Sheet.note(text: String) {
    val t = act.tv(text, 13f, act.cSecondary())
    t.setPadding(0, act.dp(4), 0, act.dp(8))
    box.addView(t)
}

fun Sheet.item(title: String, value: String? = null, sub: String? = null, onClick: () -> Unit) {
    val row = LinearLayout(act)
    row.orientation = LinearLayout.HORIZONTAL
    row.gravity = Gravity.CENTER_VERTICAL
    row.minimumHeight = act.dp(52)
    row.isClickable = true
    row.isFocusable = true
    row.setOnClickListener { onClick() }
    ripple(row)
    val col = LinearLayout(act)
    col.orientation = LinearLayout.VERTICAL
    col.setPadding(0, act.dp(6), 0, act.dp(6))
    col.addView(act.tv(title, 16f, act.cLabel()))
    if (sub != null) col.addView(act.tv(sub, 13f, act.cSecondary()))
    row.addView(col, LinearLayout.LayoutParams(0, WRAP, 1f))
    if (value != null) {
        val v = act.tv(value, 15f, act.cSecondary())
        v.setPadding(act.dp(12), 0, 0, 0)
        row.addView(v)
    }
    box.addView(row, LinearLayout.LayoutParams(MATCH, WRAP))
}

fun Sheet.toggle(
    title: String,
    value: Boolean,
    sub: String? = null,
    onLong: (() -> Unit)? = null,
    onChange: (Boolean) -> Unit
) {
    val row = LinearLayout(act)
    row.orientation = LinearLayout.HORIZONTAL
    row.gravity = Gravity.CENTER_VERTICAL
    row.minimumHeight = act.dp(56)
    row.isClickable = true
    row.isFocusable = true
    ripple(row)
    val col = LinearLayout(act)
    col.orientation = LinearLayout.VERTICAL
    col.setPadding(0, act.dp(6), 0, act.dp(6))
    col.addView(act.tv(title, 16f, act.cLabel()))
    if (sub != null) col.addView(act.tv(sub, 13f, act.cSecondary()))
    row.addView(col, LinearLayout.LayoutParams(0, WRAP, 1f))
    val sw = MaterialSwitch(act)
    sw.isChecked = value
    sw.isClickable = false
    sw.isFocusable = false
    sw.setOnCheckedChangeListener { _, c -> onChange(c) }
    row.addView(sw)
    row.setOnClickListener { sw.toggle() }
    if (onLong != null) row.setOnLongClickListener { onLong(); true }
    box.addView(row, LinearLayout.LayoutParams(MATCH, WRAP))
}
