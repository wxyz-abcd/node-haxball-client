package com.nodehaxball.client;

import android.annotation.SuppressLint;
import android.app.Dialog;
import android.graphics.Color;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.io.IOException;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Network access the WebView can't do for node-haxball:
 * - WebSockets with Haxball's Origin header (the browser always sends the app's own origin, which Haxball refuses).
 * - HTTP requests without CORS.
 * - The captcha, solved in a separate WebView that really is on www.haxball.com.
 * Binary data crosses the bridge as base64.
 */
@CapacitorPlugin(name = "HaxNet")
public class HaxNetPlugin extends Plugin {
    private static final String CAPTCHA_URL = "https://www.haxball.com/headlesstoken";

    private OkHttpClient client;
    private final Map<Integer, WebSocket> sockets = new ConcurrentHashMap<>();

    @Override
    public void load() {
        client = new OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS) // websockets stay open; HTTP calls set their own timeout below
            .build();
    }

    @Override
    protected void handleOnDestroy() {
        for (WebSocket ws : sockets.values()) ws.cancel();
        sockets.clear();
    }

    private static void applyHeaders(Request.Builder builder, JSObject headers) {
        if (headers == null) return;
        Iterator<String> keys = headers.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            String value = headers.optString(key, null);
            if (value != null) builder.header(key, value);
        }
    }

    // ---- WebSocket ----

    @PluginMethod
    public void wsConnect(PluginCall call) {
        Integer id = call.getInt("id");
        String url = call.getString("url");
        if (id == null || url == null) {
            call.reject("id and url are required");
            return;
        }
        Request.Builder builder = new Request.Builder().url(url);
        applyHeaders(builder, call.getObject("headers"));
        JSArray protocols = call.getArray("protocols");
        if (protocols != null && protocols.length() > 0) {
            StringBuilder joined = new StringBuilder();
            for (int i = 0; i < protocols.length(); i++) {
                if (i > 0) joined.append(", ");
                joined.append(protocols.optString(i));
            }
            builder.header("Sec-WebSocket-Protocol", joined.toString());
        }
        final int socketId = id;
        WebSocket ws;
        try {
            ws = client.newWebSocket(builder.build(), new WebSocketListener() {
                @Override
                public void onOpen(WebSocket webSocket, Response response) {
                    JSObject data = event(socketId);
                    data.put("protocol", response.header("Sec-WebSocket-Protocol", ""));
                    notifyListeners("wsOpen", data);
                }

                @Override
                public void onMessage(WebSocket webSocket, String text) {
                    JSObject data = event(socketId);
                    data.put("text", text);
                    notifyListeners("wsMessage", data);
                }

                @Override
                public void onMessage(WebSocket webSocket, ByteString bytes) {
                    JSObject data = event(socketId);
                    data.put("data", bytes.base64());
                    notifyListeners("wsMessage", data);
                }

                @Override
                public void onClosing(WebSocket webSocket, int code, String reason) {
                    webSocket.close(code, null);
                }

                @Override
                public void onClosed(WebSocket webSocket, int code, String reason) {
                    sockets.remove(socketId);
                    JSObject data = event(socketId);
                    data.put("code", code);
                    data.put("reason", reason);
                    data.put("wasClean", true);
                    notifyListeners("wsClose", data);
                }

                @Override
                public void onFailure(WebSocket webSocket, Throwable t, Response response) {
                    sockets.remove(socketId);
                    JSObject error = event(socketId);
                    error.put("message", t.getMessage() != null ? t.getMessage() : t.toString());
                    notifyListeners("wsError", error);
                    JSObject close = event(socketId);
                    close.put("code", 1006);
                    close.put("reason", "");
                    close.put("wasClean", false);
                    notifyListeners("wsClose", close);
                }
            });
        } catch (IllegalArgumentException e) {
            call.reject("Invalid websocket url: " + url);
            return;
        }
        sockets.put(socketId, ws);
        call.resolve();
    }

    private static JSObject event(int id) {
        JSObject data = new JSObject();
        data.put("id", id);
        return data;
    }

    @PluginMethod
    public void wsSend(PluginCall call) {
        Integer id = call.getInt("id");
        WebSocket ws = id == null ? null : sockets.get(id);
        if (ws == null) {
            call.reject("Socket is not open");
            return;
        }
        String text = call.getString("text");
        String data = call.getString("data");
        boolean queued;
        if (text != null) {
            queued = ws.send(text);
        } else {
            ByteString bytes = data == null ? ByteString.EMPTY : ByteString.decodeBase64(data);
            queued = bytes != null && ws.send(bytes);
        }
        if (queued) call.resolve();
        else call.reject("Socket is closing");
    }

    @PluginMethod
    public void wsClose(PluginCall call) {
        Integer id = call.getInt("id");
        WebSocket ws = id == null ? null : sockets.get(id);
        if (ws != null) {
            int code = call.getInt("code", 1000);
            // Only 1000 and 3000-4999 may be sent by an application.
            if (code != 1000 && (code < 3000 || code > 4999)) code = 1000;
            if (!ws.close(code, call.getString("reason"))) ws.cancel();
        }
        call.resolve();
    }

    // ---- HTTP ----

    @PluginMethod
    public void http(PluginCall call) {
        String url = call.getString("url");
        String method = call.getString("method", "GET").toUpperCase();
        if (url == null) {
            call.reject("url is required");
            return;
        }
        JSObject headers = call.getObject("headers");
        String contentType = null;
        if (headers != null) {
            Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                if (key.equalsIgnoreCase("content-type")) contentType = headers.optString(key, null);
            }
        }
        String bodyBase64 = call.getString("body");
        RequestBody body = null;
        if (bodyBase64 != null) {
            ByteString bytes = ByteString.decodeBase64(bodyBase64);
            body = RequestBody.create(bytes != null ? bytes : ByteString.EMPTY, contentType != null ? MediaType.parse(contentType) : null);
        } else if (method.equals("POST") || method.equals("PUT") || method.equals("PATCH")) {
            body = RequestBody.create(ByteString.EMPTY, null);
        }
        Request.Builder builder = new Request.Builder().url(url).method(method, body);
        applyHeaders(builder, headers);
        OkHttpClient httpClient = client.newBuilder().readTimeout(30, TimeUnit.SECONDS).build();
        httpClient.newCall(builder.build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Network error");
            }

            @Override
            public void onResponse(Call c, Response response) {
                try (Response r = response) {
                    JSObject result = new JSObject();
                    result.put("status", r.code());
                    JSObject responseHeaders = new JSObject();
                    for (String name : r.headers().names()) responseHeaders.put(name, r.header(name));
                    result.put("headers", responseHeaders);
                    result.put("body", r.body() != null ? r.body().byteString().base64() : "");
                    call.resolve(result);
                } catch (IOException e) {
                    call.reject(e.getMessage() != null ? e.getMessage() : "Network error");
                }
            }
        });
    }

    // ---- Captcha ----

    @PluginMethod
    public void captcha(PluginCall call) {
        String roomId = call.getString("roomId");
        getActivity().runOnUiThread(() -> showCaptcha(call, roomId));
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void showCaptcha(PluginCall call, String roomId) {
        final boolean[] settled = { false };
        Dialog dialog = new Dialog(getActivity(), android.R.style.Theme_DeviceDefault_NoActionBar_Fullscreen);
        FrameLayout layout = new FrameLayout(getActivity());
        layout.setBackgroundColor(Color.WHITE);
        WebView webView = new WebView(getActivity());
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        layout.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        Button cancel = new Button(getActivity());
        cancel.setText("Cancel");
        FrameLayout.LayoutParams cancelParams = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END);
        layout.addView(cancel, cancelParams);

        Runnable close = () -> {
            webView.stopLoading();
            webView.destroy();
            if (dialog.isShowing()) dialog.dismiss();
        };
        cancel.setOnClickListener(v -> {
            if (!settled[0]) {
                settled[0] = true;
                call.reject("cancelled");
            }
            close.run();
        });
        dialog.setOnCancelListener(d -> {
            if (!settled[0]) {
                settled[0] = true;
                call.reject("cancelled");
            }
            webView.destroy();
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (settled[0]) return;
                if (url.startsWith(CAPTCHA_URL)) {
                    view.evaluateJavascript(prepareScript(roomId), null);
                } else if (url.contains("/rs/api/")) {
                    // The form was sent: the page now holds the response with the token.
                    view.evaluateJavascript("document.body ? document.body.innerText : ''", value -> {
                        if (settled[0]) return;
                        settled[0] = true;
                        String text;
                        try {
                            text = new JSONArray("[" + value + "]").getString(0);
                        } catch (Exception e) {
                            text = value;
                        }
                        JSObject result = new JSObject();
                        result.put("text", text);
                        call.resolve(result);
                        close.run();
                    });
                }
            }
        });

        dialog.setContentView(layout);
        dialog.show();
        webView.loadUrl(CAPTCHA_URL);
    }

    // Same changes the desktop client makes to the token page (Recaptcha.jsx): for a room, the
    // form is sent to the client token endpoint with the room id; it is sent once the captcha is solved.
    private static String prepareScript(String roomId) {
        String room = roomId == null ? "null" : JSONObjectQuote(roomId);
        return "(function(){" +
            "var roomId=" + room + ";" +
            "var form=document.querySelector('form'); if(!form) return;" +
            "if(roomId){ form.action='https://www.haxball.com/rs/api/client';" +
            "  var input=form.querySelector('input[name=\"room\"]');" +
            "  if(!input){ input=document.createElement('input'); input.type='hidden'; input.name='room'; form.appendChild(input); }" +
            "  input.value=roomId; }" +
            "var sent=false; var timer=setInterval(function(){" +
            "  var response=document.querySelector('input[name=\"cf-turnstile-response\"],input[name=\"rcr\"]');" +
            "  if(sent||!response||!response.value) return;" +
            "  sent=true; clearInterval(timer);" +
            "  if(roomId) response.name='rcr';" +
            "  var submit=document.getElementById('submit');" +
            "  setTimeout(function(){ if(submit) submit.click(); else form.submit(); }, 100);" +
            "}, 150);" +
            "})();";
    }

    private static String JSONObjectQuote(String value) {
        return org.json.JSONObject.quote(value);
    }
}
