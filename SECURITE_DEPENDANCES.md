# Correctifs des dépendances PIA-TRACE

## Recette locale après le déploiement Ocre (base e565b0b)

Le contrôle GitHub [51542475419](https://github.com/marxist91/PAI-TRACE/actions/runs/51542475419)
a été interrompu par les audits. Résultats reproduits puis vérifiés après
`npm ci --include=dev` et `npm audit --audit-level=moderate` dans chaque projet :

| Projet | Avant | Après |
| --- | --- | --- |
| backend | 20 (2 critiques, 13 élevées, 5 modérées) | 0 |
| web | 11 (2 critiques, 8 élevées, 1 modérée) | 0 |

Ces comptes incluent les alertes propagées aux paquets parents. Ils concernent
les dépendances auditées, pas l'ensemble de la sécurité applicative.

- Prisma CLI et client conservés en 7.9.1. Versions indirectes ciblées :
  `@prisma/config → effect 3.22.6` et `prisma → mysql2 3.27.0`.
- ExcelJS conservé en 4.4.0 avec `unzipper 0.12.5`. Un test de relecture
  en flux couvre cette dépendance en plus des tests XLSX en mémoire.
- Suppression de deux dépendances inutilisées : nodemon côté API (le mode
  développement utilise tsx watch) et Zod 3 côté web. L'API utilise Zod 4.6.7.
- Autres mises à jour limitées aux versions compatibles dans les verrous npm,
  dont Multer 2.5.0, Vite 6.4.6, Axios 1.23.0 et React Router DOM 7.18.8.
  Aucun forçage global ni changement du seuil de contrôle.

Compilations API et web réussies. Tests locaux : 83 API, 21 web, 3 sur la
taille et le chargement des fichiers, 10 parcours Chrome avec API simulée.
Échanges Socket.IO locaux vérifiés en WebSocket et en polling.
PostgreSQL 17.12 isolé : 12 migrations existantes puis suites
`test:protection-db`, `test:admin-db`, `test:auth-db`,
`test:operational-views-db` et `test:official-db` réussies, dont réimport
de 406 conteneurs fictifs sans doublon. Aucune migration nouvelle.
Les vérifications locales ne remplacent pas la validation GitHub sur Node 22.

## Historique — 23 septembre 2026

Périmètre : serveur `backend` et interface `web` déployés sur Render. Le projet
mobile Expo historique n'est pas couvert par cet audit.

Audit initial npm : backend 9 alertes (6 high, 3 moderate), web 2 high.
Ces nombres incluent les dépendances parentes signalées par propagation.
Après corrections et réinstallation `npm ci --ignore-scripts` : zéro vulnérabilité
signalée par `npm audit` dans chacun des deux projets, dépendances de développement incluses.
Cela ne constitue pas une garantie d'absence de toute faille applicative.

## Changements

- Multer 2.4.0, qs 6.16.0 et fast-uri 3.1.8 dans le verrouillage backend.
- js-yaml et nanoid corrigés via le verrouillage web.
- Prisma CLI fixé à 7.9.1 pour rester aligné avec le client actuel ; pas de retour en v6.
- Overrides ciblés : `@prisma/config → deepmerge-ts 8.0.2`,
  `prisma → mysql2 3.24.4`, `exceljs → uuid 11.1.1`.
  ExcelJS reste en 4.4.0. Aucune commande `npm audit fix --force` exécutée.

Ces overrides remplacent des versions indirectes imposées par les bibliothèques
parentes. Ils devront être réévalués et retirés quand ces bibliothèques intégreront
elles-mêmes les versions corrigées. Ne pas simplement les supprimer pour mettre à jour.

## Compatibilité contrôlée

- Génération du client Prisma et compilation TypeScript réussies, sans migration.
- 76 tests backend réussis, dont lecture/écriture XLSX, imports XML, règles métier,
  compatibilité UUID des règles Excel étendues et upload Multer avec limite de taille.
- 13 tests web réussis et compilation Vite réussie.
- Le workflow GitHub exécute désormais `npm audit --audit-level=moderate` pour les
  deux projets : une nouvelle alerte moderate/high/critical ou un échec du registre
  interrompt le contrôle, sans modifier automatiquement les versions.
- Les recettes PostgreSQL isolées restent dans le workflow GitHub ; elles n'ont pas
  été relancées localement pour ce lot. Aucune donnée métier modifiée.

Les avertissements de paquets dépréciés et de bundle Vite volumineux ne sont pas tous
résolus par ce lot. Ils feront l'objet de mises à jour distinctes avec tests.
Correctif préparé localement : commit/push et redéploiement Render restent à effectuer.

Références des cas indirects :
- https://github.com/advisories/GHSA-ggr8-5vv4-36mx
- https://github.com/advisories/GHSA-w5hq-g745-h8pq
- https://github.com/advisories/GHSA-rgwj-5xj2-c3m3
