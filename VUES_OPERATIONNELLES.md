# Vues PIA et terminaux

- `/sejours` : stock PIA actuel, indépendant de toute période historique, avec filtre
  de terminal, niveaux d’alerte et export existant. Accès PIA, logisticien et admin.
- Le compteur « En séjour » et le menu PIA ouvrent cette page. Le bouton
  « Enregistrer la sortie » ouvre la fiche avec le poste PIA et la sortie sélectionnés.
  Aucune écriture à l’ouverture : destination et validation restent obligatoires.
  Après succès, retour à la liste et invalidation du cache des opérations.
- `/file-terminal` : file actuelle sans sortie terminal ni entrée/sortie PIA, limitée
  au périmètre serveur du compte. Premier enregistrement croissant, filtres par
  ancienneté UTC, manifeste associé et référence. Une date de comparaison passée
  ne reconstitue pas le stock historique de cette date.
- `createdAt` distingue anciens/nouveaux ; `updatedAt` et la date du manifeste ne
  servent pas à cette classification. Le rattachement au manifeste peut évoluer
  lors d’un réimport. Les anciennes lignes sans rattachement restent visibles.
- Les statistiques et exports existants deviennent accessibles aux trois rôles
  opérationnels. Pour un terminal, le sélecteur est fixé sur son propre périmètre ;
  les restrictions côté serveur demeurent inchangées.

## Lots traités

- Après validation d’une opération groupée, « Voir le lot » ouvre son détail.
  Le menu « Lots traités » (`/lots`) permet de retrouver une opération par numéro de
  lot, agent, conteneur, B/L, ATP ou pays. Les filtres jour, semaine et mois
  portent sur la date d’opération à Lomé (UTC), pas sur la date de saisie.
- La recherche renvoie les lots entiers. Le bouton Excel de la liste ou de la
  fiche exporte toutes les lignes du lot, avec l’agent, les dates et les notes.
  Les références des nouveaux lots sont figées dans la transaction des mouvements.
- PIA : entrées et sorties PIA. Chaque terminal : ses propres sorties terminal.
  Admin et logisticien : tous les lots. Les mêmes règles s’appliquent aux exports.
- Déploiement : sauvegarder la base, suspendre les validations groupées, appliquer
  la migration Prisma `20261226130000_operation_batches` et basculer sur la nouvelle
  version avant de reprendre les validations. Vérifier les lots repris dans le menu.
  Ne pas relancer la reprise après le déploiement.
- Les anciens mouvements ne comportaient pas d’identifiant de lot. La reprise
  regroupe uniquement 2 à 100 conteneurs distincts avec les mêmes horodatages
  techniques, agent, opération, poste, lieu, date et notes. Ces lots sont signalés
  comme « reconstitués », avec les références disponibles à la migration. Les
  destinations des anciennes entrées ne sont pas déduites des sorties ultérieures.

## Vérifications du 24 septembre 2026

82 tests backend, 20 tests frontend, builds backend/web et 3 tests de budget JS réussis.
Recette PostgreSQL isolée : stock excluant les sortis, données de manifeste présentes,
isolation LCT/Togo même avec filtre contraire, statistiques PIA, sortie validée une
seule fois et disparition du stock après validation. Exécutable avec
`TEST_DATABASE_URL=... npm run test:operational-views-db` depuis `backend`, sur une base
locale de test uniquement. Aucune modification des données en service.

Contrôle navigateur sur fixtures isolées : liens du tableau de bord, stock et retour
à tous les terminaux, filtre anciens et réinitialisation, statistiques PIA/jour,
sélecteur LCT verrouillé, bouton de sortie ouvrant le formulaire attendu. Contrôle
visuel effectué sur écran de bureau ; pas de recette mobile exhaustive.

Publication : attendre la réussite du workflow GitHub, puis déployer manuellement
le commit validé sur le service Render existant. Aucune migration de schéma requise.
