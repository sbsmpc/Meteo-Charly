package fr.meteoch.charly;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileNotFoundException;

/** #34 : un seul fichier temporaire, prêté à l'appareil photo (EXTRA_OUTPUT) le temps d'une prise de vue.
 *  Non exporté : seule l'app photo à qui l'accès est accordé pour cette prise peut l'écrire.
 *  Évite la permission CAMERA et toute permission de stockage. */
public final class CameraProvider extends ContentProvider {
  static final String NAME = "camera.jpg";

  static File file(android.content.Context c) { return new File(c.getCacheDir(), NAME); }
  static Uri uri(android.content.Context c) { return Uri.parse("content://" + c.getPackageName() + ".camera/" + NAME); }

  @Override public boolean onCreate() { return true; }
  @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    if (!NAME.equals(uri.getLastPathSegment())) throw new FileNotFoundException();
    return ParcelFileDescriptor.open(file(getContext()), ParcelFileDescriptor.parseMode(mode)
      | ParcelFileDescriptor.MODE_CREATE);
  }
  @Override public String getType(Uri uri) { return "image/jpeg"; }
  @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
  @Override public Uri insert(Uri u, ContentValues v) { return null; }
  @Override public int delete(Uri u, String s, String[] a) { return 0; }
  @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
