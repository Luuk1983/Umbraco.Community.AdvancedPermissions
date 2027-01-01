# Inhoudsmachtigingen-editor

Beheer alle machtigingsinvoeren van een gebruikersgroep over de contentboom op één plek.

## Waarvoor het dient

Bepaal precies wat elke gebruikersgroep op elk contentknooppunt mag — en hoe ver elke regel reikt — zonder de alles-of-niets-beperking van de ingebouwde machtigingen van Umbraco.

## Hoe je het gebruikt

1. **Kies een gebruikersgroep** in de werkbalk.
2. **Bekijk de twee vakken.** De **Standaardmachtigingen** vormen de basis voor alle content. De **Specifieke machtigingen** tonen de contentboom, met wat er op elke pagina is ingesteld.
3. **Klik op een pagina** om al haar machtigingen in een zijpaneel te openen. Klik op een cel om direct bij die machtiging uit te komen.
4. **Kies Toestaan, Weigeren of Niet ingesteld** per machtiging onder "Deze pagina". "Onderliggende pagina’s" gaat over alles wat eronder hangt, en staat op "Zelfde als deze pagina"; kies daar alleen iets als het moet afwijken. Met de knop **Prioriteitsoverschrijving** onder een keuze gaat die vóór de andere groepen van de gebruiker.
5. **Controleer het resultaat** in de lijst bovenaan het zijpaneel. Die toont dezelfde blokjes als de tabel, en verandert mee met je keuzes.
6. Klik op **Toepassen**, en **sla op** als je klaar bent met alle pagina’s.

## Regels voor één paginatype

Een regel geldt normaal voor alle paginatypes. Je kunt ook een regel maken voor één type: "het nieuwsteam mag de Nieuwsitems onder Nieuws bijwerken, maar niet de andere pagina’s daar". Een paginatype is wat Umbraco een **documenttype** noemt.

1. **Open de pagina boven de pagina’s die je bedoelt**, of de Standaardmachtigingen voor de hele site.
2. **Klik op "Paginatype toevoegen"** en kies het type. De regel krijgt een eigen rij in de lijst bovenaan het zijpaneel.
3. **Kies Toestaan, Weigeren of Niet ingesteld** per machtiging, en klik op Toepassen.

In de tabel krijgt de regel een eigen rij onder de pagina. In de kolom **Geldt voor** zie je welke regel voor "Alle paginatypes" is en welke voor "Alleen Nieuwsitem". De linkerhelft van de cellen toont N/A, omdat de regel niet voor de pagina zelf geldt.

- **Het gaat om de onderliggende pagina’s.** Een typeregel op Nieuws geldt voor elk Nieuwsitem daaronder, hoe diep ook, en voor nieuwe. Hij geldt nooit voor Nieuws zelf, ook niet als dat zelf een Nieuwsitem is. In de Standaardmachtigingen geldt hij voor elke pagina van dat type.
- **Binnen één groep gaat de dichtstbijzijnde regel voor,** zoals altijd. Heeft één pagina allebei, dan gaat de regel voor het paginatype vóór de regel voor alle paginatypes. Een regel voor alle paginatypes op een pagina ertussen gaat dus vóór een typeregel hogerop.
- **Ook tussen gebruikersgroepen gaat de typeregel voor,** maar niet van verder weg. Op dezelfde pagina of dichter bij de pagina gaat een regel voor één paginatype vóór een regel voor alle paginatypes, ook die van een andere gebruikersgroep. Bijvoorbeeld: niemand mag op Home verwijderen, en één groep mag daar Nieuwsitems verwijderen. Dan kan die groep de Nieuwsitems onder Home verwijderen, en verder niets.
- **Een regel op een pagina zelf gaat altijd vóór een typeregel,** ook als de typeregel Prioriteitsoverschrijving heeft. Zie het voorbeeld van de Homepage hieronder.
- **"Niet ingesteld" in een typeregel** betekent dat hier geen regel voor dat type is: die pagina’s volgen de regel voor alle paginatypes.
- **Nieuw** betekent: nieuwe pagina’s maken *onder* een pagina van dat type. Welke types iemand mag aanmaken, stel je in bij de Documenttype-machtigingeneditor.
- **Sorteren** kan niet per paginatype. Umbraco controleert het voor alle pagina’s die worden gesorteerd en voor de pagina erboven.
- **Een Toestaan voor een type voegt niets toe** als de groep die machtiging al voor alle paginatypes heeft. De uitzondering is een Weigeren voor alle paginatypes van een andere groep van de gebruiker: het Toestaan voor het type gaat daarvóór als het op dezelfde pagina of dichter bij de pagina staat.
- **Een typeregel verwijderen** doe je met de knop onderaan het zijpaneel als je hem hebt geopend, zoals "De regel voor Nieuwsitem verwijderen". Op een pagina met typeregels haalt "De regel voor alle paginatypes verwijderen" alleen de algemene regel weg.

Houd hier rekening mee, door de manier waarop Umbraco machtigingen controleert:

- **Opslaan en publiceren op een nieuwe pagina** controleert Publiceren op de pagina *erboven*. Wie alleen Nieuwsitems mag publiceren, moet eerst opslaan en daarna publiceren. Een Weigeren op Publiceren voor een paginatype geldt wel voor nieuwe pagina’s: "Opslaan en publiceren" is dan grijs.
- **Een pagina verwijderen verwijdert ook de pagina’s eronder.** Umbraco controleert alleen de pagina die wordt verwijderd. Weigeren op Verwijderen voor Homepage beschermt een homepage niet als iemand de pagina erboven verwijdert.
- **Read voor één paginatype** helpt niet als een pagina erboven verborgen is: de gebruiker kan er dan niet naartoe bladeren.

**Ga je naar Umbraco 18 of 19,** installeer daar dan versie 18.4.0, 19.1.0 of hoger van dit pakket. Oudere versies bewaren de regels voor een paginatype, maar doen er niets mee. Iemand voor wie zo’n regel iets op Weigeren zette, mag het dan misschien wel. Hetzelfde geldt als je op Umbraco 17 teruggaat naar een oudere versie.

## Goed om te weten

- **Het vraagteken** naast een machtiging legt uit wat iemand ermee mag.
- **Een streepje** betekent dat daar niets is ingesteld. De pagina volgt de bovenliggende pagina’s, en uiteindelijk de Standaardmachtigingen. Klik erop om de machtiging op deze pagina in te stellen.
- **Alleen pagina’s met regels** beperkt de boom tot de pagina’s waar iets is ingesteld. De grijze pagina’s laten alleen zien waar die staan; klik erop om ook daar machtigingen in te stellen. Met **Regel toevoegen** kies je een andere pagina.
- **Alle machtigingen van deze pagina verwijderen**, onderaan het zijpaneel, haalt alles weg wat op die pagina is ingesteld. De pagina volgt dan weer de bovenliggende pagina’s. Bij de Standaardmachtigingen ontbreekt deze knop: zet een machtiging daar op "Niet ingesteld".

Zie het tabblad **Concepten** voor Toestaan/Weigeren, bereik, de Standaardmachtigingen, de groep Alle gebruikers en Prioriteitsoverschrijving.

## Voorbeelden

**Niemand verwijdert een homepage.** Kies de groep Alle gebruikers, open de Standaardmachtigingen, klik op "Paginatype toevoegen" en kies Homepage. Zet Verwijderen op Weigeren. Dit geldt ook voor homepages die je later maakt, en het gaat vóór elk Toestaan dat een andere groep overerft, tenzij dat Prioriteitsoverschrijving heeft.

Het wijkt voor een Toestaan voor Verwijderen dat een groep op een homepage zelf heeft. Dat komt vaak voor op sites met meerdere homepages. Je kunt dat op twee manieren dichten:

- Zet het Toestaan van die groep op die homepage alleen op "Onderliggende pagina’s": "Deze pagina" op Niet ingesteld, "Onderliggende pagina’s" op Toestaan.
- Of zet op die homepage zelf Verwijderen op Weigeren met Prioriteitsoverschrijving, voor de groep Alle gebruikers. Dat moet je op elke homepage doen.

**Een knooppunt vergrendelen tegen verwijderen.** Kies de groep Alle gebruikers, open de pagina, en zet Verwijderen op Weigeren onder "Deze pagina" en op Niet ingesteld onder "Onderliggende pagina’s". Het Weigeren wint voor iedereen, ongeacht hun groepen. Alleen een Prioriteitsoverschrijving op dezelfde pagina kan het opheffen.

**Een uitzondering maken op een breed Toestaan.** Editors hebben Toestaan voor Publiceren op Home, en de onderliggende pagina’s hebben hetzelfde. Om publiceren in de tak Persberichten te stoppen terwijl elke andere machtiging behouden blijft, zet je alleen Publiceren op Weigeren bij Persberichten.

## Realtime updates

Terwijl je bewerkt, worden wijzigingen die elders zijn opgeslagen live naar dit scherm doorgevoerd.

- Een cel krijgt een **omlijning** wanneer deze door iemand anders is gewijzigd sinds je hem laadde. Een banner vermeldt hoeveel cellen conflicteerden.
- **Opgeslagen waarden laden** vervangt alleen de omlijnde cellen door wat nu is opgeslagen — alles wat je verder hebt gewijzigd blijft ongemoeid.
- **Mijn wijzigingen behouden** sluit de banner en behoudt je bewerkingen op het scherm, maar dat betekent niet dat je wijzigingen gewonnen hebben: de opgeslagen waarden zijn ongewijzigd, en opslaan zal je nog steeds om bevestiging vragen voordat ze worden overschreven.
