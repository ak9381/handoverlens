package com.handoverlens.capture;

import java.util.ArrayList;
import java.util.List;

/**
 * The property's units and rooms. Loaded from the SmartSnagFix project in Jira (the app publishes them as project
 * properties); the built-in DemoDev Skyline list is only a fallback when no SmartSnagFix project is found.
 */
final class Units {
    private static final String[] BIG = {"Balcony", "Kitchen", "Living", "Bedroom 2", "Master bedroom", "Master bath", "Hall bath"};
    private static final String[] SMALL = {"Balcony", "Kitchen", "Living", "Bath", "Bedroom 1", "Bedroom 2"};

    /** Every room name a unit can have, small units first, then "Other": what a resident picks from. */
    static String[] residentRooms() {
        java.util.LinkedHashSet<String> all = new java.util.LinkedHashSet<>(java.util.Arrays.asList(SMALL));
        all.addAll(java.util.Arrays.asList(BIG));
        all.add("Other");
        return all.toArray(new String[0]);
    }

    /** One unit: its id (what SmartSnagFix routes by), the label people know it by, and its rooms. */
    static final class Unit {
        final String id, label;
        final String[] rooms;
        Unit(String id, String label, String[] rooms) { this.id = id; this.label = label; this.rooms = rooms; }
        @Override public String toString() { return label; }
    }

    static final class Catalog {
        final String projectKey, name;
        final List<Unit> units;
        final boolean fromJira;
        Catalog(String projectKey, String name, List<Unit> units, boolean fromJira) { this.projectKey = projectKey; this.name = name; this.units = units; this.fromJira = fromJira; }
    }

    static Catalog demo() {
        List<Unit> out = new ArrayList<>();
        for (int f = 1; f <= 20; f++)
            for (int s = 1; s <= 4; s++) out.add(new Unit(String.format("A-%02d-%02d%02d", f, f, s), String.format("Unit %02d%02d", f, s), s == 1 || s == 4 ? BIG : SMALL));
        return new Catalog("HL", "DemoDev Skyline (built-in)", out, false);
    }
}
