import type { HelpEntry } from '../../../types';

/** Zone « assistant » du module « communication » (fr) : la page de conversation avec l'assistant. */
const entries: HelpEntry[] = [
  {
    id: 'communication.assistant.page',
    kind: 'page',
    title: 'Assistant',
    summary:
      "L'assistant est une conversation dans laquelle vous posez vos questions en langage courant sur les données de votre agence. Il cherche et présente des résultats, et peut préparer certaines actions que vous validez avant qu'elles soient faites.",
    purpose:
      "Il vous évite de parcourir les menus : retrouver un bien ou un bail, obtenir une liste ou un total, lister des documents, préparer une quittance de loyer ou un relevé de compte. Vous pouvez lui poser des questions libres sur toutes les données que votre rôle permet de consulter. Ce qu'il sait faire dépend de ce qui est activé pour votre agence : la phrase d'accueil annonce les sujets couverts.\n\nIl agit avec vos propres droits : une donnée que vous ne pouvez pas consulter lui reste fermée.",
    howToRead: {
      notes: [
        "Les réponses sont rédigées par une intelligence artificielle : vérifiez les chiffres importants dans l'écran concerné.",
        "Une réponse peut s'accompagner de cartes (biens, baux, documents) et d'un bouton « Résultats » qui ouvre le panneau « Résultats et documents ».",
        "Il répond d'abord : quand il le peut, il ne vous demande pas de précision et annonce ce qu'il a retenu (par exemple toutes les copropriétés, ou l'année en cours).",
        'Une liste coupée est annoncée avec le nombre total de lignes : demandez la suite ou ajoutez un filtre.',
        'Les montants de devises différentes ne sont pas additionnés : il donne un total par devise.',
        'Quand la demande est trop longue à traiter, la réponse est partielle et il le dit.',
        "Il ne voit ni les mots de passe, ni la messagerie privée, ni les pièces d'identité, ni les données hors de vos droits ou des modules de votre agence."
      ]
    },
    steps: [
      {
        title: 'Posez votre question',
        detail:
          'Écrivez dans « Écrivez votre message… », puis appuyez sur Entrée (Maj+Entrée pour passer à la ligne) ou cliquez sur « Envoyer ». Au début, vous pouvez aussi cliquer sur une suggestion.'
      },
      { title: 'Arrêtez au besoin', detail: "Pendant que la réponse s'écrit, « Arrêter la réponse » la coupe." },
      { title: 'Recommencez à zéro', detail: '« Nouvelle conversation » efface la conversation affichée.' }
    ],
    consequences: [
      'Poser une question ne modifie rien.',
      "Quand l'assistant propose de créer ou de modifier quelque chose, une carte vous montre les changements. Rien n'est enregistré avant que vous cliquiez sur « Approuver et exécuter ». L'assistant ne supprime rien.",
      'Quitter la page arrête la réponse en cours. Les conversations sont gardées dans votre historique privé.',
      "Si vos droits ou les modules de votre agence sont réduits, les conversations qui les utilisaient ne sont plus proposées dans l'historique."
    ],
    faq: [
      {
        q: "Pourquoi lire « L'assistant n'est pas activé pour cette agence » ?",
        a: "L'assistant n'a pas été activé pour votre agence. Demandez à un administrateur de l'activer."
      },
      {
        q: "Pourquoi lire « L'assistant n'est pas disponible pour ce compte » ?",
        a: "Il est réservé aux collaborateurs d'une agence."
      },
      {
        q: "L'assistant peut-il modifier mes données sans me demander ?",
        a: "Non. Une modification passe par une carte d'accord : sans votre clic sur « Approuver et exécuter », rien n'est fait."
      },
      {
        q: 'Puis-je retrouver ma conversation plus tard ?',
        a: 'Oui. Elle figure dans « Historique des conversations », visible de vous seul : vous pouvez la rouvrir avec ses résultats, ou la supprimer.'
      },
      {
        q: 'Les propriétaires, locataires et copropriétaires ont-ils cet assistant dans leur portail ?',
        a: "Non. Il est réservé aux collaborateurs de l'agence : les portails ne sont pas concernés."
      }
    ],
    permissions: {
      roles: ["Collaborateur d'une agence"],
      note: "L'assistant doit être activé pour l'agence. Il utilise vos propres droits."
    },
    related: [
      { label: "Écrire à l'assistant et valider une action", helpId: 'communication.assistant.conversation' },
      { label: 'Le panneau « Résultats et documents »', helpId: 'communication.assistant.resultats' }
    ],
    keywords: [
      'assistant',
      'IA',
      'intelligence artificielle',
      'chat',
      'discussion',
      'copilote',
      'question',
      'quittance',
      'relevé de compte'
    ]
  },
  {
    id: 'communication.assistant.conversation',
    kind: 'section',
    title: "Écrire à l'assistant et valider une action",
    summary:
      "Écrivez comme vous parleriez à un collègue. Quand l'assistant propose une action, vous la vérifiez sur une carte avant de l'approuver.",
    purpose:
      "Exemples de demandes : « Montre-moi les biens disponibles », « Quels loyers sont impayés ? », « Génère une quittance de loyer ». Vous n'avez pas à tout préciser : l'assistant répond avec une hypothèse qu'il annonce. Un numéro de bail ou un nom de bien resserre la réponse.",
    steps: [
      { title: 'Formulez la demande', detail: 'Vous pouvez enchaîner les questions dans la même conversation.' },
      {
        title: "Lisez la carte d'accord",
        detail:
          "Elle indique le module, l'enregistrement visé, les « Données concernées » (avant et après), les « Avertissements » et le temps restant avant expiration. Ces éléments sont calculés par le système, pas par l'assistant."
      },
      {
        title: 'Approuvez ou refusez',
        detail:
          "« Approuver et exécuter » fait l'action. « Refuser » ne change rien. Pour une « Action sensible », saisissez d'abord le mot demandé (CONFIRMER)."
      },
      {
        title: 'Une quittance ou un relevé de compte',
        detail:
          "L'assistant propose une carte avec le bail, le bien, la période et le montant : « Confirmer et générer » crée le document, que vous pouvez ensuite télécharger."
      }
    ],
    consequences: [
      "Après « Approuver et exécuter », la carte indique « Exécuté » avec le résultat, ou l'erreur rencontrée.",
      "Une carte non validée expire : redemandez-la à l'assistant. Les données ont pu changer entre-temps.",
      "« Refuser » n'avertit pas l'assistant : dites-le lui dans un message si vous voulez qu'il en tienne compte.",
      "Si le document demandé existe déjà, la carte l'indique (« Ce document existait déjà »)."
    ],
    faq: [
      {
        q: "L'assistant dit avoir fait quelque chose : est-ce vrai ?",
        a: "Seule la carte « Exécuté » fait foi. Si elle n'apparaît pas, rien n'a été enregistré."
      },
      {
        q: 'Pourquoi dois-je saisir un mot pour approuver ?',
        a: 'Certaines actions sont sensibles, car difficiles à annuler : la carte vous demande alors de saisir CONFIRMER.'
      },
      {
        q: "Pourquoi l'assistant refuse-t-il de supprimer ?",
        a: "Il ne peut supprimer aucune donnée. Il peut proposer une alternative comme archiver, si elle existe dans l'application."
      }
    ],
    related: [{ label: "Vue d'ensemble de l'assistant", helpId: 'communication.assistant.page' }],
    keywords: ['approuver', 'valider', 'confirmer', 'carte', 'action sensible', 'quittance', 'document', 'plan']
  },
  {
    id: 'communication.assistant.resultats',
    kind: 'section',
    title: 'Résultats et documents',
    summary:
      "Quand l'assistant produit un tableau, un graphique ou un texte, il s'ouvre dans ce panneau, à côté de la conversation.",
    purpose:
      "Sur ordinateur, le panneau apparaît à droite dès le premier résultat. Sur téléphone, il s'ouvre en plein écran avec le bouton « Résultats » ou avec la pastille « Ouvrir » du message.",
    howToRead: {
      notes: [
        "S'il y a plusieurs résultats, la liste « Résultat affiché » permet de passer de l'un à l'autre ; le dernier reçu est affiché par défaut.",
        "Un tableau trop long est coupé : le message « Résultat tronqué : seules les premières lignes sont affichées » l'indique.",
        "Limites des exports : Excel et CSV, 1 000 lignes au plus ; PDF, 100 pages au plus. Un PDF ou un PowerPoint peut ne montrer que les premières lignes, et le dit. Au-delà des limites, le contenu est coupé ou l'export refusé : ajoutez des filtres.",
        "Tout ne s'additionne pas : un solde, un taux, une moyenne ou un prix unitaire n'a pas de total juste. L'assistant refuse alors ce total, y compris dans un tableau croisé ou un graphique, et propose un autre calcul.",
        "Un tableau croisé, un graphique ou des indicateurs demandés à l'assistant ne se calculent pas sur un résultat coupé : ajoutez d'abord des filtres. Le bouton « Créer un graphique », lui, dessine les lignes affichées et le signale.",
        "Le graphique tiré d'un tableau n'est pas enregistré avec le résultat : pour le garder, téléchargez-le en image.",
        "Quand un tableau n'affiche qu'une partie des lignes, le bouton « Afficher la suite » demande les suivantes.",
        "Des montants de périodicités, de sens ou de natures différentes ne s'additionnent pas entre eux : l'assistant propose le montant comparable, par exemple le loyer mensuel équivalent ou le montant signé.",
        "Il n'y a pas de ligne « Total » sur une liste limitée, ni sur une liste qui mêle des lignes annulées ou en attente.",
        'Dans les réponses à vos questions libres, les textes de plus de 200 caractères sont coupés, et le résultat le signale.',
        "Si les comptes des propriétaires n'ont pas pu être mis à jour à temps, le résultat l'indique : vérifiez alors les montants dans l'écran concerné."
      ]
    },
    steps: [
      { title: 'Ouvrez le panneau', detail: "Cliquez sur « Résultats » dans l'en-tête si le panneau est fermé." },
      {
        title: 'Créez un graphique',
        detail:
          'Sur un tableau, « Créer un graphique » affiche la présentation la plus adaptée. Vous pouvez changer « Présentation », « Regrouper par » et « Valeur » ; « Afficher le tableau » y revient.'
      },
      {
        title: 'Téléchargez',
        detail: 'Bouton « Télécharger » : selon le résultat, CSV, Excel, image, Markdown, PDF ou PowerPoint.'
      },
      { title: 'Fermez', detail: '« Fermer le panneau » le referme ; le bouton « Résultats » le rouvre.' }
    ],
    consequences: [
      'Le panneau ne modifie rien : il présente des données et les télécharge sur votre appareil.',
      "Les résultats restent attachés à leur conversation : rouvrez-la depuis l'historique, ou téléchargez ce que vous voulez garder."
    ],
    related: [{ label: "Vue d'ensemble de l'assistant", helpId: 'communication.assistant.page' }],
    keywords: ['résultats', 'tableau', 'graphique', 'télécharger', 'excel', 'csv', 'export']
  }
];

export default entries;
