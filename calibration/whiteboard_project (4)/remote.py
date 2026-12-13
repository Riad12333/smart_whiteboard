"""remote.py -- Telecommande de presentation (2 boutons Previous / Next).

La telecommande est un peripherique USB HID "clavier" : chaque bouton envoie une
touche (souvent Page Up / Page Down, parfois fleches ou F5/B). Tkinter la recoit
donc comme un evenement <KeyPress> (keysym + keycode). Le mode "Learn remote keys"
affiche et memorise les codes reels (documentes dans le rapport).

Association : NEXT -> clic gauche, PREVIOUS -> clic droit.
"""
import time


class RemoteInput:
    DEBOUNCE = 0.15     # s : ignore l'auto-repetition de la touche

    def __init__(self, cfg):
        self.cfg = cfg
        self.learn_step = None      # None = pas d'apprentissage ; 0 = attend NEXT ; 1 = attend PREVIOUS
        self.learned = {}
        self.error = ""
        self._last = {"left": 0.0, "right": 0.0}

    @property
    def learning(self):
        return self.learn_step is not None

    # ---- utilisation normale ----
    def classify(self, keysym, keycode):
        """'left' / 'right' si la touche est un bouton de la telecommande,
        '' si reconnue mais filtree (anti-rebond), None sinon."""
        for side in ("left", "right"):
            m = self.cfg["remote"][side]
            if keysym in m["keysyms"] or keycode in m["keycodes"]:
                now = time.time()
                if now - self._last[side] < self.DEBOUNCE:
                    return ""
                self._last[side] = now
                return side
        return None

    # ---- apprentissage des codes ----
    def start_learning(self):
        self.learn_step, self.learned, self.error = 0, {}, ""

    def cancel(self):
        self.learn_step = None

    def feed(self, keysym, keycode):
        if self.learn_step == 1 and (keysym, keycode) == self.learned[0]:
            self.error = "Same key as NEXT - press the PREVIOUS button"
            return
        self.error = ""
        self.learned[self.learn_step] = (keysym, keycode)
        if self.learn_step == 0:
            self.learn_step = 1
        else:
            (ks0, kc0), (ks1, kc1) = self.learned[0], self.learned[1]
            self.cfg["remote"]["left"] = {"keysyms": [ks0], "keycodes": [kc0]}
            self.cfg["remote"]["right"] = {"keysyms": [ks1], "keycodes": [kc1]}
            self.learn_step = None

    def summary(self):
        l, r = self.cfg["remote"]["left"], self.cfg["remote"]["right"]
        return ("NEXT -> left click  : keysym %s, keycode %s" % (l["keysyms"], l["keycodes"]),
                "PREVIOUS -> right click: keysym %s, keycode %s" % (r["keysyms"], r["keycodes"]))
