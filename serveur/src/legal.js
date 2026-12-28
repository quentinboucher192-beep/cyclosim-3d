// What a server open to everybody has to say: who runs it, the rules, and what
// becomes of the data. The same text for the web page and for the application.
// who: a name, or empty for a private person who stays anonymous. contact: an e-mail.
export const VERSION = '2026-12-28'; // (accepted when an account is made)

export function legal({ who, contact, most }) {
  return [
    { title: 'Qui s’occupe de ce service', text: [
      who ? `Éditeur : ${who}.` : 'Éditeur : une personne privée, sans activité commerciale, qui a choisi de rester anonyme. Son identité est connue de l’hébergeur.',
      `Contact, pour toute question, un signalement ou une demande d’une autorité : ${contact}. Langue : français.`,
      'Hébergeur : Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis, cloudflare.com.',
      'Le service est gratuit et sans publicité.',
    ] },
    { title: 'Les règles', text: [
      'Il faut avoir 15 ans, ou l’accord d’un parent. Un parent peut demander la suppression du compte de son enfant en écrivant au contact.',
      'Un nom, un clan, une description ou un message ne doit pas insulter, menacer, tromper sur votre identité, inciter à la haine, faire de la publicité ni donner les coordonnées de quelqu’un.',
      'Partagez des parcours que vous avez le droit de partager, et qui ne montrent pas où habite une autre personne.',
      'Les temps envoyés sont ceux de vraies sorties, avec votre vrai poids. Ce qui semble impossible est mis de côté.',
      'Chacun peut signaler un parcours, un clan ou une personne avec le bouton « Signaler », un message avec son menu, ou en écrivant au contact. Un être humain lit chaque signalement ; aucune décision n’est prise par une machine seule, sauf la mise de côté d’un temps impossible.',
      'Ce qui ne respecte pas ces règles peut être retiré, un nom remplacé, un compte suspendu ou supprimé. La personne en voit la raison dans l’application et peut la contester en écrivant au contact.',
      `Un clan compte ${most} personnes au plus. Son chef et ses adjoints choisissent qui y entre et qui en sort.`,
      'Le service est fait avec soin, mais sans garantie : il peut s’arrêter ou perdre des données. L’application marche sans lui. Sur la vraie route, le code de la route et la prudence passent avant tout.',
    ] },
    { title: 'Vos données', text: [
      `Responsable : l’éditeur ci-dessus. Contact : ${contact}.`,
      'Pour faire marcher votre compte : votre nom (un surnom convient), la couleur de votre maillot, votre clan, les parcours et segments que vous partagez, vos demandes et signalements. Le début et la fin d’un parcours, cachés dans l’application, ne sont pas envoyés.',
      'Avec votre accord seulement, retiré quand vous voulez dans « Mon compte » : vos temps, le jour et l’allure de vos passages, et à part vos watts et W/kg. Avec les deux, on peut calculer votre poids.',
      'Vos sorties, seulement si vous l’activez dans « Profil » : le jour et les chiffres que vous cochez un par un, montrés à votre clan seul. La fréquence cardiaque est une donnée de santé : elle ne part que si vous cochez cette case. Décocher ou désactiver efface aussitôt ce qui n’est plus choisi, et quitter le clan efface tout. L’heure et le tracé ne sont jamais envoyés.',
      'Un temps envoyé sur un parcours ouvert à tous compte aussi pour votre clan dans la saison du mois. Le classement des clans garde le nom du clan, jamais le vôtre.',
      'Quand vous roulez ensemble en direct : votre nom, votre maillot, votre place sur la route, votre vitesse et votre cadence, montrés aux personnes de la même sortie. Si vous ouvrez votre micro, votre voix leur est transmise pendant que vous parlez, en passant par le serveur et jamais d’un ordinateur à l’autre. Rien de tout cela n’est gardé ni enregistré. La liste des personnes qui viennent est effacée au plus tard un jour après une nouvelle sortie prévue.',
      'Quand votre clan vous regarde rouler, seulement si vous l’activez : votre nom, votre cycliste (maillot, casque, teint, vélo), le parcours choisi sans ses bouts cachés, votre place dessus, votre vitesse et votre cadence, et vos watts ou votre fréquence cardiaque si vous cochez ces cases. Seul votre clan les voit, pendant que vous roulez. Le parcours est effacé du serveur à la fin de la sortie, ou à la sortie suivante de quelqu’un si la connexion s’est coupée ; le reste et les emojis ne font que passer et ne sont pas gardés.',
      'Vos messages : ils sont lus par la personne ou le clan à qui vous écrivez, et gardés sur le serveur sans chiffrement de bout en bout. La personne qui gère le service ne lit que les messages signalés. Un message privé est effacé après un an, un message de clan après trois mois, une nouvelle de clan après un mois, à la visite suivante ; vous pouvez effacer les vôtres avant. Supprimer votre compte efface vos conversations, pour l’autre personne aussi.',
      'Pour protéger le service (intérêt légitime) : une empreinte de votre adresse Internet, gardée un jour au plus, compte les inscriptions et les essais de codes.',
      'Jamais demandés : e-mail, mot de passe, poids, heure de vos sorties.',
      'Qui les voit : votre clan ou toutes les personnes qui ont un compte, selon votre choix pour chaque parcours. La personne qui gère le service voit ce qu’il faut pour traiter un signalement. Rien n’est vendu ni donné.',
      'Où : chez Cloudflare, avec une base placée en Europe. Cloudflare est une société américaine : elle voit passer votre adresse Internet et peut traiter des données hors d’Europe, avec les garanties de son contrat de protection des données.',
      'Combien de temps : jusqu’à ce que vous les retiriez ou supprimiez votre compte, tout de suite. Un compte qui n’a pas servi pendant trois ans est effacé. Les sauvegardes de l’hébergeur disparaissent en un mois environ.',
      'Vos droits : voir, corriger, récupérer, effacer, limiter ou vous opposer. Presque tout se fait dans « Mon compte » ; pour le reste, écrivez au contact. Vous pouvez aussi vous plaindre à la CNIL : cnil.fr.',
      'À part des comptes, avec votre accord demandé dans l’application et retiré quand vous voulez dans les Réglages : le comptage des installations. Une fois par jour au plus, un numéro au hasard, la version de l’application et le lieu approximatif de votre connexion (ville, à une dizaine de kilomètres près). Votre adresse Internet n’est pas gardée avec, ni aucun lien avec votre compte. Seule la personne qui gère le service voit cette carte. Effacé dès que vous refusez, ou après treize mois sans ouverture.',
      'Ni cookie, ni autre mesure d’audience.',
    ] },
  ];
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const page = (parts) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>CycloSim 3D : les clans</title><style>body{font:17px/1.6 system-ui,sans-serif;max-width:44rem;margin:0 auto;padding:2rem 1.2rem;color:#1a2233;background:#fff}h1{font-size:1.7rem}h2{margin-top:2.2rem;font-size:1.25rem}li{margin:.5rem 0}</style><h1>CycloSim 3D : les clans</h1><p>Règles et données personnelles, version du ${VERSION.split('-').reverse().join('/')}.</p>${parts.map((p) => `<h2>${esc(p.title)}</h2><ul>${p.text.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')}</html>`;
