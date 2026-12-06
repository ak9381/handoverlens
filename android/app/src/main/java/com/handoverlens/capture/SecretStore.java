package com.handoverlens.capture;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** The Jira API token is encrypted with a key held in the Android Keystore; only this app on this phone can read it. */
final class SecretStore {
    private static final String ALIAS = "handoverlens-token-key";
    private final SharedPreferences prefs;

    SecretStore(Context c) { prefs = c.getSharedPreferences("handoverlens", Context.MODE_PRIVATE); }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    void save(String site, String email, String token) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] enc = c.doFinal(token.getBytes(StandardCharsets.UTF_8));
        prefs.edit().putString("site", site).putString("email", email)
                .putString("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
                .putString("token", Base64.encodeToString(enc, Base64.NO_WRAP)).apply();
    }

    String site() { return prefs.getString("site", ""); }
    String email() { return prefs.getString("email", ""); }
    boolean has() { return !site().isEmpty() && !email().isEmpty() && prefs.contains("token"); }
    void clear() { prefs.edit().clear().apply(); }

    String token() throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP)));
        return new String(c.doFinal(Base64.decode(prefs.getString("token", ""), Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }
}
