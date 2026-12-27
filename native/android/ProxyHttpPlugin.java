package com.reka.modesl;

import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "ProxyHttp")
public class ProxyHttpPlugin extends Plugin {
    private static final Executor DIRECT_EXECUTOR = Runnable::run;
    private static final long WEBVIEW_CALLBACK_FALLBACK_MS = 1500;

    /**
     * Listener ProxyController bisa tidak terpanggil pada sebagian WebView. Tanpa cadangan ini,
     * pemanggil JavaScript menunggu selamanya dan seluruh navigasi tampak "tidak ada internet".
     * Pemanggilan pertama (listener atau pewaktu) yang menang; sisanya diabaikan.
     */
    private static Runnable resolveOnce(PluginCall call, AtomicBoolean done) {
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (done.compareAndSet(false, true)) call.resolve();
        }, WEBVIEW_CALLBACK_FALLBACK_MS);
        return () -> {
            if (done.compareAndSet(false, true)) call.resolve();
        };
    }

    @PluginMethod
    public void probe(PluginCall call) {
        String proxyUrl = call.getString("proxyUrl");
        int timeoutMs = boundedTimeout(call.getInt("timeoutMs", 1500));
        try {
            ProxyEndpoint endpoint = ProxyEndpoint.parse(proxyUrl);
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(endpoint.host, endpoint.port), timeoutMs);
            }
            JSObject result = new JSObject();
            result.put("reachable", true);
            call.resolve(result);
        } catch (Exception exception) {
            JSObject result = new JSObject();
            result.put("reachable", false);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void setProxy(PluginCall call) {
        AtomicBoolean done = new AtomicBoolean(false);
        try {
            ProxyEndpoint endpoint = ProxyEndpoint.parse(call.getString("proxyUrl"));
            if (endpoint.scheme.equals("https")) {
                call.reject("Proxy HTTPS belum didukung oleh WebView Android.");
                return;
            }
            ProxyConfig.Builder builder = new ProxyConfig.Builder()
                .addProxyRule(endpoint.normalizedUrl)
                .addBypassRule("localhost")
                .addBypassRule("127.0.0.1")
                .addBypassRule("*.local");
            ProxyController.getInstance().setProxyOverride(
                builder.build(),
                DIRECT_EXECUTOR,
                resolveOnce(call, done)
            );
        } catch (Exception exception) {
            done.set(true);
            call.reject("Tidak dapat mengaktifkan proxy pada WebView.", exception);
        }
    }

    @PluginMethod
    public void clearProxy(PluginCall call) {
        AtomicBoolean done = new AtomicBoolean(false);
        try {
            ProxyController.getInstance().clearProxyOverride(DIRECT_EXECUTOR, resolveOnce(call, done));
        } catch (Exception exception) {
            done.set(true);
            call.reject("Tidak dapat menonaktifkan proxy pada WebView.", exception);
        }
    }

    @PluginMethod
    public void request(PluginCall call) {
        Thread worker = new Thread(() -> executeRequest(call), "ModeSL-proxy-request");
        worker.start();
    }

    private void executeRequest(PluginCall call) {
        HttpURLConnection connection = null;
        try {
            String target = call.getString("url");
            String method = call.getString("method", "GET").toUpperCase(Locale.ROOT);
            String proxyUrl = call.getString("proxyUrl");
            ProxyEndpoint endpoint = ProxyEndpoint.parse(proxyUrl);
            int timeoutMs = boundedTimeout(call.getInt("connectTimeout", 15000));
            boolean binary = "blob".equals(call.getString("responseType", "text"));
            Proxy.Type proxyType =
                endpoint.scheme.startsWith("socks") ? Proxy.Type.SOCKS : Proxy.Type.HTTP;
            Proxy proxy = new Proxy(
                proxyType,
                new InetSocketAddress(endpoint.host, endpoint.port)
            );

            URL targetUrl = new URL(target);
            if (!targetUrl.getProtocol().equals("http") && !targetUrl.getProtocol().equals("https")) {
                throw new IllegalArgumentException("Proxy hanya mendukung URL HTTP dan HTTPS.");
            }
            connection = (HttpURLConnection) targetUrl.openConnection(proxy);
            connection.setRequestMethod(method);
            connection.setConnectTimeout(timeoutMs);
            connection.setReadTimeout(boundedTimeout(call.getInt("readTimeout", timeoutMs)));
            connection.setInstanceFollowRedirects(true);

            JSObject requestHeaders = call.getObject("headers");
            if (requestHeaders != null) {
                Iterator<String> keys = requestHeaders.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String value = requestHeaders.getString(key);
                    if (value != null) connection.setRequestProperty(key, value);
                }
            }

            String body = call.getString("data");
            if (body != null && !body.isEmpty() && !method.equals("GET") && !method.equals("HEAD")) {
                connection.setDoOutput(true);
                byte[] requestBytes = body.getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(requestBytes.length);
                try (java.io.OutputStream output = connection.getOutputStream()) {
                    output.write(requestBytes);
                }
            }

            int status = connection.getResponseCode();
            if (status == HttpURLConnection.HTTP_PROXY_AUTH) {
                throw new IllegalStateException("Proxy meminta autentikasi yang belum didukung.");
            }
            InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            byte[] responseBytes = stream == null ? new byte[0] : readAll(stream);

            JSObject headers = new JSObject();
            for (Map.Entry<String, List<String>> entry : connection.getHeaderFields().entrySet()) {
                String name = entry.getKey();
                List<String> values = entry.getValue();
                if (name != null && values != null) {
                    headers.put(name.toLowerCase(Locale.ROOT), String.join(", ", values));
                }
            }

            JSObject result = new JSObject();
            result.put("status", status);
            result.put("url", connection.getURL().toString());
            result.put("headers", headers);
            result.put(
                "data",
                binary
                    ? Base64.encodeToString(responseBytes, Base64.NO_WRAP)
                    : new String(responseBytes, StandardCharsets.UTF_8)
            );
            call.resolve(result);
        } catch (Exception exception) {
            call.reject(
                exception.getMessage() == null ? "Permintaan melalui proxy gagal." : exception.getMessage(),
                exception
            );
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static byte[] readAll(InputStream stream) throws Exception {
        try (InputStream input = stream; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return output.toByteArray();
        }
    }

    private static int boundedTimeout(Integer value) {
        if (value == null) return 15000;
        return Math.max(500, Math.min(value, 60000));
    }

    private static final class ProxyEndpoint {
        final String scheme;
        final String host;
        final int port;
        final String normalizedUrl;

        private ProxyEndpoint(String scheme, String host, int port, String normalizedUrl) {
            this.scheme = scheme;
            this.host = host;
            this.port = port;
            this.normalizedUrl = normalizedUrl;
        }

        static ProxyEndpoint parse(String raw) throws Exception {
            URI uri = new URI(raw == null ? "" : raw.trim());
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            String host = uri.getHost();
            int port = uri.getPort();
            if (
                host == null ||
                port < 1 ||
                port > 65535 ||
                !(scheme.equals("http") ||
                    scheme.equals("https") ||
                    scheme.equals("socks4") ||
                    scheme.equals("socks5"))
            ) {
                throw new IllegalArgumentException("Alamat proxy tidak valid.");
            }
            if (uri.getUserInfo() != null) {
                throw new IllegalArgumentException("Proxy dengan autentikasi URL belum didukung.");
            }
            if (host.startsWith("[") && host.endsWith("]")) {
                host = host.substring(1, host.length() - 1);
            }
            String displayHost = host.contains(":") ? "[" + host + "]" : host;
            return new ProxyEndpoint(
                scheme,
                host,
                port,
                scheme + "://" + displayHost + ":" + port
            );
        }
    }
}
