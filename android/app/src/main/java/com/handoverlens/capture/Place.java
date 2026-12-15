package com.handoverlens.capture;

import android.content.Context;
import android.content.SharedPreferences;

/** The unit and room, set once and carried forward to every next defect (and the next launch) until changed. */
final class Place {
    private final SharedPreferences prefs;

    Place(Context c, String file) { prefs = c.getSharedPreferences(file, Context.MODE_PRIVATE); }

    void set(Units.Unit unit, String room) { prefs.edit().putString("unit", unit.id).putString("room", room).putString("label", unit.label + ", " + room).apply(); }

    /** What the top bar says while the property is still loading (empty when nothing was ever picked). */
    String savedLabel() { return prefs.getString("label", ""); }

    /** The saved unit, if it is still in this property's list. */
    Units.Unit unit(Units.Catalog cat) {
        String id = prefs.getString("unit", "");
        if (cat != null) for (Units.Unit u : cat.units) if (u.id.equals(id)) return u;
        return null;
    }

    /** The saved room, if the saved unit is still in the list and still has it. */
    String room(Units.Catalog cat) {
        Units.Unit u = unit(cat);
        String r = prefs.getString("room", "");
        if (u != null) for (String x : u.rooms) if (x.equals(r)) return r;
        return null;
    }

    /** The room last picked, for a walk row while the list is still loading. */
    String savedRoom() { return prefs.getString("room", ""); }

    void clear() { prefs.edit().clear().apply(); }
}
