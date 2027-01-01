# Content-toegangsweergave

Beantwoord de vraag "wat kan deze gebruiker of groep hier echt doen?" — met een volledige uitleg.

## Waarvoor het dient

Deze weergave toont de **effectieve** (volledig opgeloste) machtiging voor elke gebruiker of gebruikersgroep op elk contentknooppunt, en legt precies uit hoe elk resultaat tot stand kwam.

## Hoe je het gebruikt

1. **Kies een gebruiker of een gebruikersgroep** in de werkbalk.
2. **Blader door de contentboom.** Elke cel toont of een machtiging is toegestaan of geweigerd voor het gekozen onderwerp.
3. **Klik op een cel** om de onderbouwing te openen: welke groep bijdroeg, vanaf welk knooppunt, en of het expliciet of geërfd was.
4. Wanneer een **Prioriteitsoverschrijving** het resultaat veranderde, toont de onderbouwing wat het zonder die overschrijving zou zijn geweest.

## Regels voor één paginatype

Een regel kan beperkt zijn tot één paginatype (zie **Concepten**). De tabel toont per pagina het resultaat, met die regels meegerekend. In de onderbouwing staat zo’n regel op een eigen rij, met het type achter de groep: "Schrijvers, alleen Nieuwsitem". De ster staat bij de rij die het resultaat bepaalde, ook als één groep op dezelfde pagina twee regels heeft die elkaar tegenspreken. Een gedimde rij met "wijkt voor de regel voor dit paginatype" is een regel voor alle paginatypes die niet meetelde, omdat de regel voor het paginatype ervoor gaat.

## Startnodes

De weergave houdt ook rekening met de **startnodes** van het onderwerp, omdat Umbraco elke node daarbuiten blokkeert voordat er naar machtigingen wordt gekeken.

- De **startnodekaart** onder de kiezer zegt of startnodes het onderwerp beperken, en toont de geldende startnodes met wie elke startnode heeft ingesteld: een gebruikersgroep, of het eigen account van de gebruiker. Ingestelde startnodes die niets veranderen (gedekt door een hogere, vervangen of verwijderd) worden niet getoond.
- Een node die het onderwerp niet kan bereiken, toont **geblokkeerde** cellen (grijs, gearceerd, met een slotje) in plaats van toestaan of weigeren:
  - **Alleen navigeren (startnodes)**: een bovenliggende node van een startnode. Umbraco toont hem in de boom zodat de gebruiker naar de startnode kan navigeren, maar hij kan niet worden geopend.
  - **Niet zichtbaar (startnodes)**: buiten alle startnodes, dus verborgen.
- Klik op een geblokkeerde cel om te zien waarom, en wat de machtigingen zouden zijn als de node binnen een startnode viel.
- Met een gebruikersgroep geselecteerd gebruikt de weergave de eigen startnode van die groep. Een gebruiker krijgt de gecombineerde startnodes van al hun groepen; kies dus een gebruiker om het echte resultaat te zien.

## Inhoudssjabloon aanmaken

Een inhoudssjabloon (Document Blueprint) aanmaken vanuit een document vereist twee dingen: de machtiging **Inhoudssjabloon aanmaken** op het document, en **toegang tot inhoudssjablonen** via een startnode voor inhoudssjablonen. Advanced Permissions beheert alleen het eerste.

- Is Inhoudssjabloon aanmaken toegestaan maar heeft het onderwerp geen toegang tot inhoudssjablonen, dan wordt de cel **gedimd** getoond, net als in de Documenttype-toegangsweergave: de toegestane machtiging is nog te zien, maar de actie verschijnt niet in de backoffice. Klik erop om te zien waarom.
- Klik op de cel: de onderbouwing zegt of het onderwerp toegang tot inhoudssjablonen heeft.
- Met een gebruikersgroep geselecteerd gebruikt de weergave de eigen startnode voor inhoudssjablonen van die groep. Kies een gebruiker om het gecombineerde resultaat van al hun groepen te zien.

Zie het tabblad **Concepten** voor hoe machtigingen worden opgelost.
