# Machtigingsconcepten

Advanced Permissions bouwt voort op het machtigingsmodel van Umbraco en voegt fijnmazigere controle toe. Deze pagina legt de kernconcepten uit die elke editor en weergave deelt.

<a id="allow-deny"></a>
## Toestaan, Weigeren en overerven

Elke machtigingsinvoer is **Toestaan** of **Weigeren**. Er is geen aparte "overerven"-waarde: een machtiging die je **niet instelt** heeft simpelweg geen invoer, en het knooppunt erft wat van toepassing is van de dichtstbijzijnde bovenliggende (of de Standaardmachtigingen).

- **Toestaan** verleent de machtiging.
- **Weigeren** trekt de machtiging actief in — ook een machtiging die van een bovenliggende werd geërfd.
- **Niet ingesteld (overerven)** behoudt wat het knooppunt anders zou erven.

Anders dan bij de ingebouwde machtigingen van Umbraco staat elke machtiging los: je kunt er één op een knooppunt overschrijven en de rest laten overerven.

<a id="scope"></a>
## Bereik

Elke invoer heeft een **bereik** dat bepaalt hoe ver de regel reikt:

- **Alleen dit knooppunt** — geldt voor het knooppunt zelf, niet voor de onderliggende.
- **Dit knooppunt en onderliggende** — geldt voor het knooppunt en alles eronder.
- **Alleen onderliggende** — geldt voor de onderliggende, maar niet voor het knooppunt zelf.

In de editors voor contentmachtigingen en Library-machtigingen stel je dit in met twee kolommen: **Deze pagina** en **Onderliggende pagina’s** (in de Library: **Dit item** en **Onderliggende items**). "Zelfde als deze pagina" is één invoer voor allebei. Wijken ze af, dan krijgt elke kant een eigen invoer.

Hiermee druk je patronen uit als "vergrendel de takwortel, maar laat alles eronder open".

<a id="page-types"></a>
## Regels voor één paginatype

In de editor voor contentmachtigingen kun je een regel ook beperken tot één **paginatype**, dat Umbraco een documenttype noemt. Zo’n regel gaat over de onderliggende pagina’s van dat type, hoe diep ook, of over de hele site als hij in de Standaardmachtigingen staat. Hij geldt nooit voor de pagina waarop hij is ingesteld.

Voor de pagina die hij bereikt is het een **overgeërfde** invoer zoals elke andere. De dichtstbijzijnde invoer van een groep telt, en op dezelfde pagina gaat de regel voor het paginatype vóór de regel voor alle paginatypes.

Ook tussen gebruikersgroepen is het een eigen niveau. Op hetzelfde knooppunt of dichter bij de pagina gaat een regel voor één paginatype vóór een regel voor alle paginatypes, ook die van een andere gebruikersgroep. Bijvoorbeeld: niemand mag op Home verwijderen, en één groep mag daar Nieuwsitems verwijderen. Dan kan die groep de Nieuwsitems onder Home verwijderen, en verder niets.

In het filter van het menu Aanmaken is elke regel voor één paginatype, behalve het standaardgedrag. Daar geldt dezelfde volgorde: op hetzelfde knooppunt of dichter bij de pagina gaat een regel voor één paginatype vóór een standaardgedrag, ook dat van een andere gebruikersgroep.

<a id="default-row"></a>
## De Standaardmachtigingen

De **Standaardmachtigingen** staan in een eigen vak in de editors voor contentmachtigingen en Library-machtigingen, boven de **Specifieke machtigingen**: de machtigingen die op een pagina of item zijn ingesteld. De Standaardmachtigingen vormen de basis: een invoer hier geldt overal, tenzij een specifiekere invoer die overschrijft.

Ze gelden ook voor de plekken zonder knooppunt om een invoer op te zetten: bovenaan de contentboom en de Library, en in hun prullenbakken. Iets op het hoogste niveau aanmaken, verplaatsen, kopiëren, publiceren of sorteren vraagt die machtiging in de Standaardmachtigingen. Een prullenbak legen of er iets definitief uit verwijderen vraagt **Verwijderen**; een item terugzetten vraagt **Verplaatsen**, en **Node bekijken** om op te zoeken waar het vandaan kwam. Startnodes worden nog steeds eerst gecontroleerd.

<a id="default-behaviour"></a>
## Het standaardgedrag van het menu Aanmaken

De Filtereditor menu Aanmaken heeft geen Standaardmachtigingen, want een filter geeft geen machtigingen. Hij heeft regels voor de **hele site**, en een **standaardgedrag**: Toestaan of Weigeren voor elk paginatype zonder eigen regel, ook voor types die later worden toegevoegd.

Je stelt het in voor de hele site en per pagina, net als een regel voor een paginatype. Is er niets ingesteld, dan is het Toestaan. Binnen een groep telt de dichtstbijzijnde regel, en op één pagina gaat een regel voor het paginatype vóór het standaardgedrag. "Alleen Nieuwsitems onder Nieuws" is het standaardgedrag Weigeren op Nieuws, met Toestaan voor Nieuwsitem.

<a id="all-users"></a>
## De groep Alle gebruikers

De **groep Alle gebruikers** is een basislijn die elke backoffice-gebruiker bereikt, in welke groepen die ook zit. Combineer het met een Weigeren om een knooppunt in één invoer voor iedereen te vergrendelen: een Weigeren op het knooppunt zelf gaat vóór elke invoer van een andere groep, behalve een met Prioriteitsoverschrijving op datzelfde knooppunt. Een Weigeren dat alleen wordt overgeërfd, of in de Standaardmachtigingen staat, wijkt voor een Toestaan op het knooppunt zelf. Het wijkt ook voor een Toestaan voor één paginatype van een andere groep, als dat op hetzelfde knooppunt of dichter bij de pagina staat.

<a id="priority-override"></a>
## Prioriteitsoverschrijving

Als een gebruiker tot meerdere groepen behoort, kunnen die het oneens zijn, en de normale volgorde landt niet altijd waar je wilt. **Prioriteitsoverschrijving** is de bewuste noodoplossing: markeer de invoer die moet winnen, en die gaat vóór de invoeren van de andere groepen van de gebruiker. Dat geldt alleen tussen invoeren op hetzelfde niveau: een invoer op het knooppunt zelf gaat nog steeds vóór een overgeërfde invoer, gemarkeerd of niet. Gebruik het spaarzaam.

<a id="resolution"></a>
## Hoe conflicten worden opgelost

Bij het bepalen of een gebruiker een machtiging op een knooppunt heeft, verzamelt het pakket elke toepasselijke invoer van elke groep waartoe de gebruiker behoort (inclusief de groep Alle gebruikers), respecteert het bereik van elke invoer en past deze volgorde toe, hoogste eerst:

1. **Expliciet Weigeren** overschrijft al het andere.
2. **Expliciet Toestaan** overschrijft elke geërfde machtiging.
3. **Geërfd Weigeren** overschrijft een geërfd Toestaan.
4. **Geërfd Toestaan**.

Op hetzelfde knooppunt of dichter bij de pagina gaat een regel voor één paginatype vóór een regel voor alle paginatypes, ook die van een andere gebruikersgroep. In het filter van het menu Aanmaken is het standaardgedrag de regel voor alle paginatypes.

In de editor voor contentmachtigingen is een regel voor één paginatype altijd overgeërfd, dus alles wat op de pagina zelf is ingesteld gaat ervoor.

Als nergens in de boom een invoer van toepassing is, is de standaard **Weigeren** voor contentmachtigingen (**Toestaan** voor het menu Aanmaken en de elementtypen van de Library). Een invoer met Prioriteitsoverschrijving gaat vóór de andere op hetzelfde niveau: vóór elke andere expliciete invoer als die op het knooppunt zelf staat, en vóór elke andere overgeërfde invoer als die overgeërfd is. Hebben meerdere invoeren op dat niveau Prioriteitsoverschrijving, dan beslist de volgorde hierboven daartussen.

<a id="start-nodes"></a>
## Startnodes

Startnodes bepalen welk deel van de contentboom een gebruiker überhaupt kan bereiken. Umbraco controleert ze **vóór** elke machtiging.

- **Een gebruikersgroep** heeft één startnode, roottoegang of geen. Een groep zonder startnode geeft **geen** toegang tot content.
- **Meerdere groepen** worden gecombineerd: de gebruiker bereikt de startnode van elke groep, en een hogere startnode dekt een lagere op dezelfde tak.
- **Startnodes en machtigingen staan los van elkaar.** Een machtiging uit de ene groep geldt ook binnen een startnode die een andere groep levert.
- **Een startnode op het gebruikersaccount** vervangt elke groepsstartnode boven of onder hem op dezelfde tak, zelfs roottoegang. Op een tak die geen groepsstartnode dekt, geeft hij juist extra toegang.
- **Beheerders** bereiken alles alleen omdat hun groep roottoegang heeft. Er is geen andere uitzondering.
- **Verwijderde startnodes of startnodes in de prullenbak** worden genegeerd. Als de eigen startnode van een gebruiker wordt verwijderd, valt de gebruiker terug op de startnodes van de groepen.
- **De Library heeft eigen startnodes**, die Umbraco *elementstartnodes* noemt. Een gebruikersgroep heeft één elementstartnode (een Library-map), toegang tot de hele Library, of geen. Ze worden precies zo gecombineerd als contentstartnodes, en Umbraco controleert ze vóór elke Library-machtiging.
- **Na een upgrade vanaf Umbraco 17 of eerder** heeft alleen de groep Beheerders toegang tot de hele Library. Elke andere bestaande gebruikersgroep heeft geen elementstartnode, dus de gebruikers ervan kunnen de Library pas bereiken als je de groep er een geeft.
- **Inhoudssjablonen (Document Blueprints) hebben ook eigen startnodes.** Een gebruikersgroep heeft één startnode voor inhoudssjablonen (een sjablonenmap in de Library), toegang tot alle inhoudssjablonen, of geen.
- Sommige pickers kunnen zo worden ingesteld dat ze startnodes negeren, en zoeken in de backoffice past ze iets anders toe. De toegangsweergaven tonen de regels van de boom en de editor.

## Inhoudssjablonen aanmaken

Sinds Umbraco 19 vereist het aanmaken van een inhoudssjabloon (Document Blueprint) vanuit een document twee dingen:

- de machtiging **Inhoudssjabloon aanmaken** op het document, die Advanced Permissions beheert, en
- **toegang tot inhoudssjablonen**: een startnode voor inhoudssjablonen op een van de groepen van de gebruiker of op de gebruiker zelf, of toegang tot alle inhoudssjablonen.

Zonder toegang tot inhoudssjablonen ontbreekt de actie in de backoffice, ook waar Advanced Permissions Inhoudssjabloon aanmaken toestaat. De Content-toegangsweergave markeert die cellen en legt het uit in de onderbouwing.

## Gedeelde content in meertalige sites

Op een document dat per taal verschilt, zijn sommige velden gedeeld door alle talen. Sinds Umbraco 19 is voor het bewerken van die gedeelde velden de gebruikersgroepinstelling **Allow editing shared content** nodig. Zonder die instelling blijven de gedeelde velden alleen-lezen, ook waar Advanced Permissions Bijwerken toestaat. Geüpgradede sites nemen deze instelling over uit hun oude configuratie.

Advanced Permissions beheert deze instelling niet, en de toegangsweergaven tonen haar niet. Kan een gebruiker een document wel openen maar een veld niet wijzigen, controleer dan deze instelling en de taaltoegang van de groep.
