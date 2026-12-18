package com.handoverlens.capture;

import android.content.Context;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * A critical step's video check on the phone: 6 evenly spaced frames of a video up to 30 s, each 768 px or less and
 * 170 KB or less as JPEG (a fresh encode carries no EXIF). Only the frames are sent; the video never leaves the phone.
 */
final class VideoCheck {
    private VideoCheck() { }

    /** The frames, or a sentence saying why not (too long, too short, not readable). */
    static Object frames(Context ctx, Uri video) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(ctx, video);
            String d = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            long ms = d == null ? 0 : Long.parseLong(d);
            if (ms < 1000) return "The video is too short. Film the step for a few seconds.";
            if (ms > PhoneBlock.VIDEO_MAX_S * 1000L + 500) return "Keep the video under " + PhoneBlock.VIDEO_MAX_S + " seconds.";
            List<byte[]> out = new ArrayList<>();
            for (long t : PhoneBlock.frameTimesMs(ms, PhoneBlock.FRAMES)) {
                Bitmap b = r.getFrameAtTime(t * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                if (b == null) continue;
                byte[] j = jpeg(b);
                b.recycle();
                if (j != null) out.add(j);
            }
            return out.isEmpty() ? "This video could not be read. Record it again." : out;
        } catch (Exception e) {
            return "This video could not be read. Record it again.";
        } finally {
            try { r.release(); } catch (Exception ignored) { }
        }
    }

    /** Scaled to 768 px on the long side, then the quality steps down until it fits 170 KB; null when it never does. */
    static byte[] jpeg(Bitmap b) {
        float scale = Math.min(1f, PhoneBlock.FRAME_PX / (float) Math.max(b.getWidth(), b.getHeight()));
        Bitmap s = scale < 1f ? Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * scale), Math.round(b.getHeight() * scale), true) : b;
        try {
            for (int q = 80; q >= 35; q -= 15) {
                ByteArrayOutputStream o = new ByteArrayOutputStream();
                s.compress(Bitmap.CompressFormat.JPEG, q, o);
                if (o.size() <= PhoneBlock.FRAME_BYTES) return o.toByteArray();
            }
            return null;
        } finally {
            if (s != b) s.recycle();
        }
    }
}
