package app.cyclosim.telephone;

import android.app.Activity;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The window of the application: its pages (assets/www) in a WebView, and what a page cannot
 * do alone: files, requests to any address, choosing and sharing a file. See mobile/noeud/.
 */
public class Ecran extends Activity {
  static final String CHEZ = "appassets.androidplatform.net", PAGE = "https://" + CHEZ + "/index.html";
  private static final int CHOISIR = 1, ENREGISTRER = 2;
  private WebView web;
  private boolean pret = false;
  private long partie = 0;
  private final Map<String, JSONObject> demandes = new ConcurrentHashMap<>();
  private String attente = null, aEcrire = null;
  private JSONArray recus = new JSONArray();

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    android.util.Log.i("CycloSim", "ouverture" + (b == null ? "" : " (de nouveau)"));
    WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
    new File(getCacheDir(), "export").mkdirs();
    ouvre();
    lisIntent(getIntent());
  }

  private void ouvre() {
    final FrameLayout cadre = new FrameLayout(this);
    cadre.setBackgroundColor(Color.parseColor("#0b1020"));
    web = new WebView(this);
    web.setBackgroundColor(Color.parseColor("#0b1020"));
    cadre.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    // (beside the bars of the phone and above its keyboard, on every version)
    cadre.setOnApplyWindowInsetsListener((v, i) -> {
      if (Build.VERSION.SDK_INT >= 30) {
        Insets m = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
        v.setPadding(m.left, m.top, m.right, m.bottom);
        return WindowInsets.CONSUMED;
      }
      v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
      return i.consumeSystemWindowInsets();
    });
    setContentView(cadre);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setTextZoom(100);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.addJavascriptInterface(new Pont(), "Pont");
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onConsoleMessage(ConsoleMessage m) {
        android.util.Log.println(m.messageLevel() == ConsoleMessage.MessageLevel.ERROR ? android.util.Log.ERROR : android.util.Log.INFO, "CycloSim", m.message() + " @" + m.lineNumber());
        return true;
      }
    });
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
        if (CHEZ.equals(q.getUrl().getHost())) return false;
        dehors(q.getUrl().toString());
        return true;
      }
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) {
        return CHEZ.equals(q.getUrl().getHost()) ? sers(q.getUrl()) : null;
      }
      // (the page was stopped by the phone, short of memory: opened again, not twice in a row)
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
        ((ViewGroup) v.getParent()).removeView(v);
        v.destroy();
        pret = false;
        long t = System.currentTimeMillis();
        if (t - partie < 20000) finish();
        else ouvre();
        partie = t;
        return true;
      }
    });
    web.loadUrl(PAGE);
  }

  // ------------------------------------------------------------ what the page reads
  private static final Map<String, String> TYPES = new HashMap<>();
  static {
    String[] t = {"html", "text/html", "js", "text/javascript", "css", "text/css", "png", "image/png", "jpg", "image/jpeg", "webp", "image/webp", "json", "application/json"};
    for (int i = 0; i < t.length; i += 2) TYPES.put(t[i], t[i + 1]);
  }
  private static String type(String p) {
    String t = TYPES.get(p.substring(p.lastIndexOf('.') + 1));
    return t == null ? "application/octet-stream" : t;
  }
  private static WebResourceResponse rep(int code, String type, Map<String, String> tete, InputStream corps) {
    Map<String, String> h = tete == null ? new HashMap<>() : tete;
    h.put("Cache-Control", "no-store");
    return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, code, code == 200 ? "OK" : "Etat", h, corps == null ? new ByteArrayInputStream(new byte[0]) : corps);
  }

  private WebResourceResponse sers(Uri u) {
    String p = u.getPath();
    try {
      if (p.startsWith("/__net/")) return reseau(demandes.remove(p.substring(7)));
      if (p.equals("/__fs")) {
        String f = u.getQueryParameter("p");
        if (f != null && f.startsWith("/app/")) return rep(200, "application/octet-stream", null, getAssets().open("www" + propre(f.substring(4))));
        return rep(200, "application/octet-stream", null, new FileInputStream(vrai(f)));
      }
      return rep(200, type(p), null, getAssets().open("www" + propre(p.equals("/") ? "/index.html" : p)));
    } catch (IOException e) {
      return rep(404, "text/plain", null, null);
    }
  }

  private static String propre(String p) throws IOException {
    if (p == null || p.contains("..") || p.indexOf('\0') >= 0) throw new IOException("chemin");
    return p;
  }
  // /data/… and /cache/… of the page: the two folders of the application, nothing else
  private File vrai(String p) throws IOException {
    propre(p);
    if (p.equals("/data") || p.startsWith("/data/")) return new File(getFilesDir(), "donnees" + p.substring(5));
    if (p.equals("/cache") || p.startsWith("/cache/")) return new File(getCacheDir(), p.substring(6));
    throw new NoSuchFileException(p);
  }

  private WebResourceResponse reseau(JSONObject d) {
    HttpURLConnection c = null;
    try {
      URL url = new URL(d.getString("url"));
      if (!"https".equals(url.getProtocol())) throw new IOException("https");
      c = (HttpURLConnection) url.openConnection();
      c.setConnectTimeout(20000);
      c.setReadTimeout(60000);
      c.setInstanceFollowRedirects(d.optBoolean("suivre", true));
      c.setUseCaches(false);
      c.setRequestMethod(d.getString("method"));
      JSONObject t = d.getJSONObject("headers");
      for (Iterator<String> k = t.keys(); k.hasNext(); ) {
        String n = k.next();
        c.setRequestProperty(n, t.getString(n));
      }
      if (t.isNull("user-agent")) c.setRequestProperty("User-Agent", "CycloSim3D");
      if (!d.isNull("body")) {
        byte[] b = Base64.decode(d.getString("body"), Base64.DEFAULT);
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(b.length);
        try (OutputStream o = c.getOutputStream()) { o.write(b); }
      }
      int code = c.getResponseCode();
      // (a page may not be answered « elsewhere »: asked without following, it is a failure)
      if (code >= 300 && code < 400) throw new IOException("ailleurs");
      Map<String, String> h = new HashMap<>();
      for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet())
        if (e.getKey() != null && !e.getKey().toLowerCase().matches("set-cookie|content-encoding|content-security-policy|transfer-encoding|connection")) h.put(e.getKey(), String.join(", ", e.getValue()));
      String type = c.getContentType();
      InputStream in = code >= 400 ? c.getErrorStream() : code == 204 ? null : c.getInputStream();
      return rep(code, type == null ? "application/octet-stream" : type.split(";")[0].trim(), h, in);
    } catch (Exception e) {
      android.util.Log.w("CycloSim", "reseau: " + e.getClass().getSimpleName());
      if (c != null) c.disconnect();
      return rep(599, "text/plain", null, null);
    }
  }

  private void dehors(String u) {
    if (!u.startsWith("https://")) return;
    runOnUiThread(() -> {
      try {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)));
      } catch (ActivityNotFoundException e) { /* no browser */ }
    });
  }

  private void dis(String id, Object v) {
    runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.__natif(" + JSONObject.quote(id) + "," + v + ")", null); });
  }

  // ------------------------------------------------------------ what the page asks for
  class Pont {
    @JavascriptInterface public void demande(String id, String json) {
      try {
        demandes.put(id, new JSONObject(json));
      } catch (JSONException e) { /* answered as a failure */ }
    }

    @JavascriptInterface public String fichier(String quoi, String a, String b, String data) {
      try {
        File f = vrai(a);
        switch (quoi) {
          case "ecrit": case "cree": case "ajoute": {
            byte[] o = "texte".equals(b) ? data.getBytes(StandardCharsets.UTF_8) : Base64.decode(data, Base64.DEFAULT);
            if (quoi.equals("cree")) Files.write(f.toPath(), o, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            else if (quoi.equals("ajoute")) Files.write(f.toPath(), o, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
            else Files.write(f.toPath(), o);
            return "";
          }
          case "dossier": Files.createDirectories(f.toPath()); return "";
          case "renomme": Files.move(f.toPath(), vrai(b).toPath(), StandardCopyOption.REPLACE_EXISTING); return "";
          case "copie": Files.copy(f.toPath(), vrai(b).toPath(), StandardCopyOption.REPLACE_EXISTING); return "";
          case "efface": if ("tout".equals(b)) efface(f); else Files.delete(f.toPath()); return "";
          case "etat": return f.exists() ? f.length() + " " + f.lastModified() + " " + (f.isDirectory() ? 1 : 0) : "!ENOENT";
          case "liste": {
            File[] l = f.listFiles();
            if (l == null) return "!ENOENT";
            JSONArray r = new JSONArray();
            for (File x : l) r.put(new JSONArray().put(x.getName()).put(x.isDirectory() ? 1 : 0));
            return r.toString();
          }
        }
        return "!EINVAL";
      } catch (NoSuchFileException e) {
        return "!ENOENT";
      } catch (FileAlreadyExistsException e) {
        return "!EEXIST";
      } catch (IOException e) {
        return getFilesDir().getUsableSpace() < 1 << 20 ? "!ENOSPC" : "!EIO";
      }
    }

    @JavascriptInterface public void ouvrir(String u) { dehors(u); }

    /** The page is there: what was opened with the application meanwhile, once */
    @JavascriptInterface public String recu() {
      synchronized (Ecran.this) {
        pret = true;
        String r = recus.toString();
        recus = new JSONArray();
        return r;
      }
    }
    @JavascriptInterface public void quitter() { runOnUiThread(() -> moveTaskToBack(true)); }

    @JavascriptInterface public void demander(String id, String quoi, String json) {
      runOnUiThread(() -> {
        try {
          JSONObject o = new JSONObject(json);
          if (quoi.equals("connexion")) { connexion(id, o.getString("url"), o.getString("retour")); return; }
          if (quoi.equals("partager")) {
            File f = vrai(o.getString("fichier"));
            Uri u = new Uri.Builder().scheme("content").authority(Partage.NOM).appendPath(f.getName()).build();
            Intent i = new Intent(Intent.ACTION_SEND).setType(o.getString("type")).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri(f.getName(), u));
            // (straight to one application when it is there, else the list of all of them)
            if (!o.has("vers") || !ouvre(o.getString("vers"), u, f.getName(), o.getString("type"))) startActivity(Intent.createChooser(i, o.getString("nom")));
            dis(id, true);
            return;
          }
          if (attente != null) dis(attente, "null");
          attente = id;
          if (quoi.equals("choisir")) {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, o.optBoolean("plusieurs"));
            startActivityForResult(i, CHOISIR);
          } else if (quoi.equals("enregistrer")) {
            aEcrire = o.getString("fichier");
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(o.getString("type")).putExtra(Intent.EXTRA_TITLE, o.getString("nom")), ENREGISTRER);
          } else dis(id, "null");
        } catch (Exception e) {
          if (id.equals(attente)) attente = null;
          dis(id, "null");
        }
      });
    }
  }

  // A file opened by, or given to, that application. False: it is not there, or takes no such file.
  private boolean ouvre(String appli, Uri u, String nom, String type) {
    for (String quoi : new String[] { Intent.ACTION_VIEW, Intent.ACTION_SEND }) for (String t : new String[] { type, "application/gpx", "application/octet-stream" }) {
      Intent i = new Intent(quoi).setPackage(appli).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      if (quoi.equals(Intent.ACTION_VIEW)) i.setDataAndType(u, t);
      else i.setType(t).putExtra(Intent.EXTRA_STREAM, u);
      i.setClipData(ClipData.newRawUri(nom, u));
      try {
        startActivity(i);
        return true;
      } catch (ActivityNotFoundException | SecurityException e) { /* the next way */ }
    }
    return false;
  }

  private static void efface(File f) throws IOException {
    File[] l = Files.isSymbolicLink(f.toPath()) ? null : f.listFiles();
    if (l != null) for (File x : l) efface(x);
    Files.delete(f.toPath());
  }

  @Override protected void onActivityResult(int quoi, int res, Intent i) {
    super.onActivityResult(quoi, res, i);
    final String id = attente, de = aEcrire;
    attente = null;
    aEcrire = null;
    if (id == null) return;
    if (res != RESULT_OK || i == null) { dis(id, "null"); return; }
    new Thread(() -> {
      if (quoi == CHOISIR) dis(id, prends(uris(i)));
      else try (InputStream in = new FileInputStream(vrai(de)); OutputStream o = getContentResolver().openOutputStream(i.getData(), "w")) {
        copie(in, o);
        dis(id, true);
      } catch (Exception e) {
        dis(id, false);
      }
    }).start();
  }

  private static List<Uri> uris(Intent i) {
    List<Uri> l = new ArrayList<>();
    ClipData c = i.getClipData();
    if (c != null) for (int k = 0; k < c.getItemCount(); k++) { if (c.getItemAt(k).getUri() != null) l.add(c.getItemAt(k).getUri()); }
    if (l.isEmpty() && i.getData() != null) l.add(i.getData());
    if (l.isEmpty() && i.hasExtra(Intent.EXTRA_STREAM)) {
      Object s = i.getExtras().get(Intent.EXTRA_STREAM);
      if (s instanceof Uri) l.add((Uri) s);
    }
    return l;
  }

  private static void copie(InputStream in, OutputStream o) throws IOException {
    byte[] b = new byte[65536];
    for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
  }

  /** Copies them here: the right to read them ends with the window. -> [{ fichier, nom }] */
  private JSONArray prends(List<Uri> l) {
    JSONArray r = new JSONArray();
    int k = 0;
    for (Uri u : l) {
      if (!"content".equals(u.getScheme())) continue;
      String nom = "fichier";
      try (Cursor c = getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
        if (c != null && c.moveToFirst() && c.getString(0) != null) nom = c.getString(0);
      } catch (Exception e) { /* without a name */ }
      File d = new File(getCacheDir(), "recu");
      d.mkdirs();
      File f = new File(d, System.currentTimeMillis() + "-" + (k++));
      try (InputStream in = getContentResolver().openInputStream(u); OutputStream o = new FileOutputStream(f)) {
        copie(in, o);
        r.put(new JSONObject().put("fichier", "/cache/recu/" + f.getName()).put("nom", nom));
      } catch (Exception e) { /* gone meanwhile */ }
    }
    return r;
  }

  private void lisIntent(Intent i) {
    if (i == null || i.getAction() == null || i.getAction().equals(Intent.ACTION_MAIN) || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
    final List<Uri> l = uris(i);
    if (l.isEmpty()) return;
    new Thread(() -> {
      JSONArray r = prends(l);
      synchronized (this) {
        for (int k = 0; k < r.length(); k++) recus.put(r.opt(k));
        if (!pret) return;
      }
      runOnUiThread(() -> web.evaluateJavascript("window.__telephone.recu()", null));
    }).start();
  }

  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    setIntent(i);
    lisIntent(i);
  }

  // The page of Strava where one signs in, in a window of its own: closed on the way back
  private void connexion(String id, String url, String retour) {
    final Dialog d = new Dialog(this, android.R.style.Theme_Material_NoActionBar);
    final WebView w = new WebView(this);
    final boolean[] fini = {false};
    w.getSettings().setJavaScriptEnabled(true);
    w.getSettings().setDomStorageEnabled(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);
    w.setWebViewClient(new WebViewClient() {
      private boolean vu(String u) {
        if (!u.startsWith(retour)) return false;
        if (!fini[0]) {
          fini[0] = true;
          try { dis(id, new JSONObject().put("url", u)); } catch (JSONException e) { dis(id, "null"); }
          d.dismiss();
        }
        return true;
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
        String u = q.getUrl().toString();
        return vu(u) || !u.startsWith("https://");
      }
      @Override public void onPageStarted(WebView v, String u, android.graphics.Bitmap b) { if (vu(u)) v.stopLoading(); }
    });
    d.setContentView(w);
    d.setOnDismissListener(x -> {
      if (!fini[0]) { fini[0] = true; dis(id, "null"); }
      w.destroy();
    });
    d.setOnKeyListener((x, k, e) -> {
      if (k != android.view.KeyEvent.KEYCODE_BACK || e.getAction() != android.view.KeyEvent.ACTION_UP || !w.canGoBack()) return false;
      w.goBack();
      return true;
    });
    d.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    d.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    d.show();
    w.loadUrl(url);
  }

  // Back: closes what is open, then the screen before, then leaves
  @Override public void onBackPressed() {
    if (!pret) { super.onBackPressed(); return; }
    web.evaluateJavascript("window.__telephone.retour()", (v) -> { if (!"true".equals(v)) moveTaskToBack(true); });
  }
}
