#!/usr/bin/env python3
"""Tray icon for the Pi session hub, showing how many turns wait for a reply.

The hub runs this script and writes the waiting count to its standard input, one
number per line. Menu choices are written to standard output as hub command names.
"""

import os
import sys
import tempfile

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("AyatanaAppIndicator3", "0.1")
from gi.repository import AyatanaAppIndicator3 as AppIndicator  # noqa: E402
from gi.repository import GLib, Gtk  # noqa: E402

ICON = """<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
<circle cx="32" cy="32" r="30" fill="{fill}"/>
<text x="32" y="44" font-family="sans-serif" font-size="{size}" font-weight="bold" fill="#fff" text-anchor="middle">{text}</text>
</svg>"""

icon_dir = tempfile.mkdtemp(prefix="pi-hub-tray-")


def icon_name(count: int) -> str:
    """Write the icon for a count and return its theme name; a new name makes hosts reload it."""
    text = "π" if count == 0 else str(count) if count < 100 else "99+"
    fill = "#555" if count == 0 else "#2563eb"
    size = 34 if len(text) < 3 else 24
    name = f"pi-hub-{count}"
    path = os.path.join(icon_dir, f"{name}.svg")
    if not os.path.exists(path):
        with open(path, "w", encoding="utf-8") as file:
            file.write(ICON.format(fill=fill, size=size, text=text))
    return name


def send(command: str) -> None:
    print(command, flush=True)


indicator = AppIndicator.Indicator.new("pi-hub", icon_name(0), AppIndicator.IndicatorCategory.APPLICATION_STATUS)
indicator.set_icon_theme_path(icon_dir)
indicator.set_status(AppIndicator.IndicatorStatus.ACTIVE)
indicator.set_title("Pi hub")

menu = Gtk.Menu()
summary = Gtk.MenuItem(label="No turns waiting")
summary.set_sensitive(False)
menu.append(summary)
menu.append(Gtk.SeparatorMenuItem())
for label, command in [("Next waiting turn", "next"), ("Sessions", "manager"), ("Show or hide", "toggle")]:
    item = Gtk.MenuItem(label=label)
    item.connect("activate", lambda _item, command=command: send(command))
    menu.append(item)
menu.show_all()
indicator.set_menu(menu)
# A middle click, or a primary click on hosts that forward it, shows the next turn.
indicator.set_secondary_activate_target(menu.get_children()[2])


def on_input(source, condition) -> bool:
    if condition & (GLib.IO_HUP | GLib.IO_ERR):
        Gtk.main_quit()
        return False
    line = source.readline()
    if not line:
        Gtk.main_quit()
        return False
    try:
        count = max(0, int(line.strip()))
    except ValueError:
        return True
    indicator.set_icon_full(icon_name(count), f"{count} waiting")
    summary.set_label("No turns waiting" if count == 0 else f"{count} turn{'s' if count != 1 else ''} waiting")
    return True


GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP | GLib.IO_ERR, on_input)
Gtk.main()
