# Content Permissions Editor

Beheer alle machtigingsinvoeren van een gebruikersgroep over de contentboom op één plek.

## Waarvoor het dient

Bepaal precies wat elke gebruikersgroep op elk contentknooppunt mag — en hoe ver elke regel reikt — zonder de alles-of-niets-beperking van de ingebouwde machtigingen van Umbraco.

## Hoe je het gebruikt

1. **Kies een gebruikersgroep** in de werkbalk.
2. **Blader door de contentboom.** De Standaardmachtigingen staan in een eigen blok boven de boom en vormen de basis voor alle content; de boom toont welke knooppunten invoeren hebben.
3. **Klik op een pagina** om al haar machtigingen in een zijpaneel te openen. Klik op een cel om direct bij die machtiging uit te komen.
4. **Kies Toestaan, Weigeren of Niet ingesteld** per machtiging. "Pagina’s eronder" volgt "Deze pagina", totdat je daar iets anders kiest. Het vlaggetje naast een keuze maakt er een Prioriteitsoverschrijving van.
5. Klik op **Toepassen**, en **sla op** als je klaar bent met alle pagina’s.

## Goed om te weten

- **Een streepje** betekent dat daar niets is ingesteld. De pagina volgt de pagina’s erboven, en uiteindelijk de Standaardmachtigingen. Klik erop om de machtiging op deze pagina in te stellen.
- **Alleen pagina’s met regels** beperkt de boom tot de pagina’s waar iets is ingesteld. De grijze pagina’s laten alleen zien waar die staan; klik erop om ook daar machtigingen in te stellen. Met **Regel toevoegen** kies je een andere pagina.
- **Alle machtigingen van deze pagina verwijderen**, onderaan het zijpaneel, haalt alles weg wat op die pagina is ingesteld. De pagina volgt dan weer de pagina’s erboven.

Zie het tabblad **Concepten** voor Toestaan/Weigeren, bereik, de Standaardmachtigingen, de groep Alle gebruikers en Prioriteitsoverschrijving.

## Voorbeelden

**Een knooppunt vergrendelen tegen verwijderen.** Voeg één invoer toe: groep Alle gebruikers, Weigeren, Verwijderen, bereik "Alleen dit knooppunt". Het Weigeren wint voor iedereen.

**Een uitzondering maken op een breed Toestaan.** Editors hebben Toestaan voor Publiceren op Home met bereik "Dit knooppunt en onderliggende". Om publiceren onder de tak Persberichten te stoppen terwijl elke andere machtiging behouden blijft, voeg je één Weigeren voor Publiceren op Persberichten toe.
