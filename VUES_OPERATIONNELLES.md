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

### Progression et traitement des restants

- Le filtre de période choisit les lots par date d’opération. La progression reste
  la situation actuelle, même si une sortie intervient après cette période.
  Progression = sorties PIA confirmées / taille initiale du lot. Les restants
  regroupent les conteneurs en route et en séjour. Seuls les seconds sont
  sélectionnables pour la sortie par un agent PIA, un logisticien ou un admin.
- Un dossier introuvable ou dont le parcours ne correspond plus est signalé
  « À vérifier », sans le classer comme sorti ni autoriser son traitement.
  Un lot est clôturé lorsque toutes ses unités sont sorties de la PIA.
- Dans la fiche, « Voir les restants » filtre la liste. Sans sélection manuelle,
  « Traiter les sorties restantes » propose les unités en séjour du lot. La
  confirmation reste obligatoire et crée un lot de sortie distinct. Les versions
  des dossiers et la destination commune sont revérifiées lors de la validation.
- Dans la fiche, la recherche (conteneur, B/L, ATP, terminal ou destination actuelle)
  se combine avec la situation : restants, en route, en séjour, sortis ou à vérifier.
  Changer de filtre efface la sélection. Une sortie groupée ne propose que les
  unités visibles en séjour, dans la limite de 100. « Voir tout le lot » réinitialise
  les deux filtres. Les indicateurs restent ceux du lot complet.
- Depuis l’historique ou la fiche, « Excel du lot » garde les références d’origine.
  « Excel de suivi » ajoute une
  feuille Suivi pour tout le lot, y compris lorsque la liste est filtrée.
  Le séjour est arrêté à la sortie ou à l’heure de génération du fichier (UTC).
- Dans les listes opérationnelles, chaque identifiant de lot correspond à l’étape
  et à la période exportées. Une cellule vide ne prouve pas une absence de
  mouvement : une action individuelle ou un lot hors périmètre n’a pas de numéro
  visible. Le classeur statistique détaille les lots autorisés dans une feuille
  dédiée ; son décompte tient compte du filtre de terminal.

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
