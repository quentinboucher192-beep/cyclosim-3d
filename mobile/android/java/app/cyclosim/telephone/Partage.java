package app.cyclosim.telephone;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Lends the files of cache/export, one by one, to the application chosen to share them. */
public class Partage extends ContentProvider {
  static final String NOM = "app.cyclosim.telephone.partage";

  private File fichier(Uri u) throws FileNotFoundException {
    String nom = u.getLastPathSegment();
    if (nom == null || nom.contains("/") || nom.contains("..")) throw new FileNotFoundException();
    File f = new File(new File(getContext().getCacheDir(), "export"), nom);
    if (!f.isFile()) throw new FileNotFoundException();
    return f;
  }

  @Override public boolean onCreate() { return true; }

  @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
    return ParcelFileDescriptor.open(fichier(u), ParcelFileDescriptor.MODE_READ_ONLY);
  }

  @Override public Cursor query(Uri u, String[] quoi, String a, String[] b, String c) {
    MatrixCursor m = new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
    try {
      File f = fichier(u);
      m.addRow(new Object[] {f.getName(), f.length()});
    } catch (FileNotFoundException e) { /* nothing to show */ }
    return m;
  }

  @Override public String getType(Uri u) {
    String n = String.valueOf(u.getLastPathSegment()).toLowerCase();
    if (n.endsWith(".gpx")) return "application/gpx+xml";
    if (n.endsWith(".jpg")) return "image/jpeg";
    if (n.endsWith(".zip")) return "application/zip";
    return "application/octet-stream";
  }

  @Override public Uri insert(Uri u, ContentValues v) { return null; }
  @Override public int delete(Uri u, String a, String[] b) { return 0; }
  @Override public int update(Uri u, ContentValues v, String a, String[] b) { return 0; }
}
