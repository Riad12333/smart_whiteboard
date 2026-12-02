# Amendements au cahier des charges (v1.0 → v1.1)

Le cahier v1.0 reste la référence. Ce document le corrige et le complète. En cas de conflit, v1.1 prime.

## A. Corrections importantes

1. **Fichiers protégés : ajouter le JavaScript.**
   La section 2 ne parle que de fichiers Python. Or le site en ligne (GitHub Pages) est la version web, dont le moteur vision est en JS. Liste gelée : voir AGENTS.md (camera, detection_ml, detection_marker, calibration, mapping, remote, core_logic, settings, interaction, config, models, tests).

2. **Contradiction MediaPipe.**
   La section 2.1 interdit de « remplacer par MediaPipe », mais la version web utilise déjà MediaPipe Tasks Vision. Nouvelle formulation : *« Le moteur de détection actuel, quel qu'il soit, reste exactement tel quel. Aucun autre moteur n'est ajouté. »*

3. **Interface utilisable avec la main (absent de v1.0).**
   L'UI doit se piloter avec un doigt et deux boutons. Ajout d'un mode « Projection » (cibles >= 56 px, pas de survol, pas de glisser obligatoire) en plus du mode « Bureau ». Tout élément activable porte `data-hand-target` ou `data-action`. Sans cela, un Studio dense type Miro est inutilisable devant la classe.

4. **Stack technique : décision.**
   Le web actuel est statique, sans build, publié depuis la branche `gh-pages`. Décision : nouveau projet `frontend/` (Vite + React + TypeScript + Tailwind + shadcn/ui + Lucide), compilé en fichiers statiques dans `web/app/`. Les modules vision sont importés tels quels depuis `web/js/` (alias), jamais copiés ni modifiés. Next.js est écarté (serveur inutile). Konva pour le canvas, PDF.js pour les documents.

5. **Stratégie « version de secours ».**
   `web/index.html` (version actuelle) reste intacte et fonctionnelle. La nouvelle application vit sous `/app/`. Un lien « Ancienne interface » existe dans les réglages. En cas de problème le jour de la démo, on ouvre l'ancienne.

6. **Couleur émeraude.**
   `#10B981` ne respecte pas le contraste en texte sur blanc. Jetons validés dans `skills/smart-classroom-frontend/SKILL.md`. En mode MARQUEUR (vert) avec projection, prévoir un accent bleu alternatif.

7. **Rappel de périmètre.**
   L'application notée du cours est l'application Python. Cette nouvelle interface est la version web (démonstration et bonus). Elle ne remplace pas le livrable Python et ne doit pas le modifier.

## B. Priorités (le délai est court : démonstration le 9 décembre)

**P0, indispensable (à finir avant le 6 décembre)** : design system et thème clair/sombre ; Dashboard (Overview, My Courses, Course Library) ; Teaching Studio avec canvas (stylo, surligneur, gomme, formes, texte, post-it, image, zoom/déplacement, pages, annuler/rétablir, autosave, export PNG) ; lecteur PDF avec vue partagée ; mode Présentation ; Spotlight ; barre d'état vision en lecture seule ; mode Projection utilisable à la main.

**P1, très visible** : QR de présence (simulé, étiqueté) ; sélecteur aléatoire (roue) ; Recording Studio (enregistrement réel du canvas via MediaRecorder si disponible, sinon simulation) ; assistant IA (interface + service simulé) ; minuteur.

**P2, seulement si le temps le permet** : Lesson Planner complet, calques avancés, modèles, Email Assistant, annonces, calculatrice, mind map.

**P3, hors périmètre pour la démonstration** : calculatrice graphique, visionneuse 3D, rotation/recadrage avancés des images, Split View à séparateurs multiples. À livrer comme « bientôt » seulement si un bouton ne peut pas être retiré (sinon retirer le bouton : pas de bouton décoratif).

## C. Éléments ajoutés
- Langue de l'interface : français par défaut, anglais en option (fichiers de traduction).
- Données simulées centralisées dans `frontend/src/services/mock/`, derrière des interfaces TypeScript (`CourseService`, `AttendanceService`, `AiService`…).
- Persistance locale : IndexedDB pour documents et pages, localStorage pour préférences.
- Non-régression : script `scripts/guard-vision.sh`, tests existants `node --test web/tests/*.test.mjs`, smoke tests Playwright.
- Déploiement : build vers `web/app/`, publication par la branche `gh-pages` comme aujourd'hui.

## D. Critères d'acceptation ajoutés
15. `GUARD OK` sur toute la durée du projet.
16. Le parcours Dashboard → Studio → dessiner → page suivante → PDF → Spotlight → retour se fait entièrement avec le curseur main et les deux boutons, sans souris.
17. Les fonctions simulées affichent « Simulation ».
18. L'ancienne interface fonctionne toujours.
