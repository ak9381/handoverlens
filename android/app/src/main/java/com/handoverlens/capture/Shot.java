package com.handoverlens.capture;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;

/**
 * A photo from the phone's camera app, made ready to send: turned upright, at most 1600 px on its long side, a fresh
 * JPEG of at most 160 KB (the server's portal path takes 230,000 characters as a data URL). The fresh JPEG carries no
 * EXIF, so no location leaves the phone; the time is the moment the camera returned it (docs/contractor-phone-contract.md, section 6).
 */
final class Shot {
    static final int MAX_BYTES = 160_000;
    static final int MAX_SIDE = 1600;
    static final String AUTHORITY = "com.handoverlens.capture.shots";
    private Shot() { }

    /** Where the camera app writes the photo: one file in the app's cache, handed out only for this capture. */
    static File file(android.content.Context c) { return new File(c.getCacheDir(), "shot.jpg"); }
    static Uri uri() { return Uri.parse("content://" + AUTHORITY + "/shot.jpg"); }

    /** Upright, scaled and compressed until it fits; null when the bytes are not a picture. */
    static byte[] prepare(byte[] raw) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
        if (o.outWidth <= 0) return null;
        int sample = 1;
        while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= MAX_SIDE) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap b = BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
        if (b == null) return null;
        int deg = 0;
        try {
            int or = new android.media.ExifInterface(new ByteArrayInputStream(raw)).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1);
            deg = or == 6 ? 90 : or == 3 ? 180 : or == 8 ? 270 : 0;
        } catch (Exception ignored) { }
        return fit(b, deg);
    }

    /** Rotates, then steps the size and quality down until the JPEG is at most MAX_BYTES. */
    static byte[] fit(Bitmap b, int deg) {
        float scale = Math.min(1f, MAX_SIDE / (float) Math.max(b.getWidth(), b.getHeight()));
        for (int round = 0; round < 6; round++) {
            Matrix m = new Matrix();
            m.postRotate(deg);
            m.postScale(scale, scale);
            Bitmap s = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
            for (int q = 85; q >= 45; q -= 10) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                s.compress(Bitmap.CompressFormat.JPEG, q, out);
                if (out.size() <= MAX_BYTES) return out.toByteArray();
            }
            scale *= 0.75f;
        }
        return null;
    }

    /** The resident's mark drawn into the photo, so the site team sees the spot on the request itself. */
    static Bitmap marked(Bitmap b, double px, double py, float density) {
        if (px < 0 || py < 0) return b;
        Bitmap m = b.copy(Bitmap.Config.ARGB_8888, true);
        Canvas c = new Canvas(m);
        float r = Math.max(m.getWidth(), m.getHeight()) / 22f;
        Paint edge = new Paint(Paint.ANTI_ALIAS_FLAG), ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(r / 3);
        edge.setColor(MainActivity.PAPER);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(r / 6);
        ring.setColor(MainActivity.REFUSED);
        float x = (float) (px * m.getWidth()), y = (float) (py * m.getHeight());
        c.drawCircle(x, y, r, edge);
        c.drawCircle(x, y, r, ring);
        return m;
    }

    /** Hands the camera app one writable file, and nothing else. Not exported: reached only through a granted URI. */
    public static final class Provider extends ContentProvider {
        @Override public boolean onCreate() { return true; }
        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws java.io.FileNotFoundException {
            if (!"shot.jpg".equals(uri.getLastPathSegment())) throw new java.io.FileNotFoundException();
            return ParcelFileDescriptor.open(file(getContext()), ParcelFileDescriptor.parseMode(mode.contains("w") ? "rwt" : "r"));
        }
        @Override public String getType(Uri uri) { return "image/jpeg"; }
        @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
        @Override public Uri insert(Uri u, ContentValues v) { return null; }
        @Override public int delete(Uri u, String s, String[] a) { return 0; }
        @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
    }
}
