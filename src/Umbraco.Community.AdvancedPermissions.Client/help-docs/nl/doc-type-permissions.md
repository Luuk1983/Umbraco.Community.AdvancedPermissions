# Filtereditor menu Aanmaken

Filter welke paginatypes een gebruikersgroep in het menu Aanmaken van Umbraco vindt, en waar.

## Waarvoor het dient

Umbraco bepaalt welke documenttypes onder een pagina kunnen worden aangemaakt. Die lijst is voor iedereen hetzelfde. Hier filter je hem voor een gebruikersgroep: **Weigeren** haalt een type eruit, **Toestaan** laat het staan. Een paginatype is wat Umbraco een **documenttype** noemt.

Het is een **filter, geen machtiging**:

- Zonder regels staat alles wat Umbraco toelaat in het menu Aanmaken.
- Een filter voegt nooit een type toe dat Umbraco op die pagina niet toelaat.
- Een filter geeft niet de machtiging om aan te maken. Die stel je in bij de editor voor contentmachtigingen. Zonder die machtiging is er helemaal geen menu Aanmaken.

## Het standaardgedrag

Het **standaardgedrag** beslist over elk paginatype zonder eigen regel, ook over types die later aan de site worden toegevoegd. Is er niets ingesteld, dan is het Toestaan.

Bijvoorbeeld **alleen Nieuwsitems onder Nieuws**:

1. Open Nieuws en zet het standaardgedrag op **Weigeren**.
2. Klik op **Paginatype toevoegen**, kies Nieuwsitem en zet dat op **Toestaan**.

Je hoeft niet elk ander type apart te weigeren, en een nieuw type blijft vanzelf uit het menu.

## Hoe je het gebruikt

1. **Kies een gebruikersgroep** in de werkbalk.
2. **Bekijk de twee vakken.** **Hele site** bevat de regels voor het menu Aanmaken van elke pagina en van het hoogste niveau. **Per pagina** toont de contentboom, met wat er op elke pagina is ingesteld.
3. **Klik op een pagina** om de regels ervan in een zijpaneel te openen. Klik op een regel om daar meteen naartoe te gaan.
4. **Kies Toestaan, Weigeren of Niet ingesteld** voor het standaardgedrag en voor elk paginatype. **Deze pagina** is het menu Aanmaken van de pagina zelf, **Onderliggende pagina’s** zijn de menu's van de pagina's eronder.
5. **Pas toe**, en **sla op** als je klaar bent met alle pagina's.

## Welke regel telt

**Binnen één gebruikersgroep** telt de dichtstbijzijnde regel: eerst de pagina zelf, dan de pagina's erboven, en uiteindelijk de hele site. Op één pagina gaat een regel voor het paginatype vóór het standaardgedrag. Een standaardgedrag van Weigeren op een pagina verbergt dus ook een type dat hogerop was toegestaan.

**Tussen de groepen van een gebruiker:**

- Een regel op de pagina zelf gaat vóór overgeërfde regels.
- Op dezelfde pagina of dichterbij gaat een regel voor één paginatype vóór het standaardgedrag van een andere groep. Twee groepen met elk een eigen lijst op Nieuws tellen daardoor op: wie in allebei zit, krijgt allebei de lijsten.
- Verder gaat Weigeren vóór Toestaan.
- Een groep zonder regels brengt niets terug wat een andere groep weigert.

**Alle gebruikers** telt voor iedereen. Zet het standaardgedrag daarvan voor de hele site op Weigeren, en geef elke groep de types die nodig zijn.

## Houd hier rekening mee

- **Verplaatsen, kopiëren en terugzetten worden ook gefilterd.** Umbraco controleert dezelfde lijst als iemand een pagina naar een andere plek verplaatst of kopieert, of er een terugzet uit de prullenbak. Een standaardgedrag van Weigeren op Nieuws houdt dus ook tegen dat andere types daarheen worden verplaatst. Pagina's die er al staan, kun je nog steeds bewerken en sorteren.
- **Een oudere versie van dit pakket** kent het standaardgedrag niet. Alles wat het verbergt, kan daar weer worden aangemaakt.

## Goed om te weten

- **Een streepje** betekent dat er op die pagina niets is ingesteld: die volgt de pagina's erboven, en uiteindelijk de regels voor de hele site.
- **Je kunt een type ook weigeren op een pagina waar het niet kan.** Regels gelden ook voor de onderliggende pagina's, en daar kan het misschien wel. De **Filterweergave menu Aanmaken** laat zien wat er in het menu van elke pagina staat.
- **Paginatype toevoegen** biedt de types aan die ergens op de site kunnen worden aangemaakt.
- **Alleen pagina's met regels** beperkt de boom tot de pagina's waar iets is ingesteld. Met **Regel toevoegen** kies je een andere pagina.
- **Alle regels hier verwijderen**, onderaan het zijpaneel, haalt alles weg wat op die pagina is ingesteld.

Zie het tabblad **Concepten** voor Toestaan/Weigeren, het standaardgedrag, de groep Alle gebruikers en Prioriteitsoverschrijving.
