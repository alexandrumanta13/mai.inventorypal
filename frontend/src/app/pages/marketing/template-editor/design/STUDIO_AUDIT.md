# Audit Studio de șabloane

Data: 20 decembrie 2026
Pagina: `/marketing/templates/:id/edit`

Cum am verificat: codul actual din `main`, construit și rulat local cu produse și șabloane inventate, la 1440, 1280 și 390 px. Pagina live cerea autentificare, deci nu am văzut șablonul real cu numărul 1. Auditul descrie Studio de dinainte de modificări.

## Stadiu, 20 decembrie 2026

**Făcute, doar în frontend, nepublicate pe live:**

- Defectele 1–8.
- Ecranul nou: un rând sus, structura în stânga, emailul în centru, setările în dreapta, fiecare cu derulare proprie. Se scrie direct pe email. Pe telefon se vede câte o zonă.
- Publicarea cu verificări: subiect, texte de completat, linkuri, descrierea fotografiei, voucher, preț și stoc citite din nou, mărime.
- Biblioteca: 17 modele în cinci categorii, fără prețuri, reduceri sau termene inventate. Ce trebuie scris de om apare ca `[completează: ...]` și oprește publicarea.
- Reguli pentru cititoare de peste 40 de ani: text de 17 px, nimic sub 14 px, butoane de cel puțin 48 px, contrast de minimum 4,5:1 calculat automat, titluri marcate pentru cititoarele de ecran.

**Rămase:** produse alese după regulă, blocuri salvate, categorii cu imagine, rezultate pe bloc, verificarea automată a voucherelor. Au nevoie de backend.

**Schimbat față de propunere:** previzualizarea „Dark Mode” a fost scoasă, pentru că era doar o simulare și nu arăta ce face Gmail. Trimiterea de test nu mai are varianta „Simulare rapidă”.

## Pe scurt

Studio are piesele potrivite: blocuri, produse din stoc, identitate pe magazin, email de test. Nu e încă sigur de folosit. Patru situații duc la muncă pierdută fără avertisment, iar previzualizarea arată alt email decât cel care pleacă. Apoi, ecranul cere prea mult deodată: pe un laptop de 1280 × 720, emailul începe abia la 464 px și rămân vizibili 256 px din el.

## Defecte de reparat întâi

Primele cinci au fost reproduse în browser.

| # | Ce se întâmplă | De ce contează | Reparația |
| --- | --- | --- | --- |
| 1 | **Previzualizarea HTML pierde tot designul.** Din 198 de stiluri și 6 blocuri `<style>` trimise de server, în pagină ajung zero. Angular le curăță, pentru că HTML-ul e dat ca text simplu. | Nu poți judeca emailul înainte de publicare. | Marchează HTML-ul ca sigur cu `bypassSecurityTrustHtml` și păstrează `sandbox=""`, cum face deja pagina Campanii. |
| 2 | **Ce scrii chiar înainte să pleci se pierde.** Salvarea automată așteaptă circa o secundă, iar plecarea din pagină o anulează. | Subiectul schimbat ultimul rămâne cel vechi, deși pagina părea să salveze singură. | Salvează la ieșire și avertizează dacă salvarea a eșuat. |
| 3 | **Codul MJML scris manual dispare.** Se salvează, dar la reîncărcare apare vechea variantă din blocuri, iar următoarea modificare șterge codul scris. | Muncă pierdută, fără niciun mesaj. | Întreabă înainte de trecerea la cod și salvează șablonul ca „doar cod”, fără blocurile vechi. |
| 4 | **Un șablon rapid înlocuiește tot la un click.** Schimbă conținutul, subiectul și textul de lângă subiect, fără întrebare, apoi se salvează automat. | Un click greșit schimbă un email gata făcut. | Mută șabloanele la crearea unui email nou. În Studio, cere confirmare și păstrează „Anulează”. |
| 5 | **Textele de pornire promit lucruri neverificate:** codurile `EXTRA10` și `VIP15`, „până la -70%”, „până Duminică la 23:59”, „transport gratuit peste 299 lei”. | Pot ajunge la clienți oferte care nu există. | Lasă câmpurile goale și oprește publicarea până sunt completate. Codurile vin dintr-o listă de vouchere reale. |
| 6 | Mesajele de eroare apar în pagină, în spatele ferestrei deschise: email de test, produse, încărcare de imagini. | Pare că butonul nu face nimic. | Arată eroarea în fereastra în care a apărut. |
| 7 | Subsolul cu dezabonarea poate fi șters sau dublat din listă. | Afli abia la publicare, dintr-un mesaj în engleză. | Fixează antetul și subsolul: se editează, nu se șterg. |
| 8 | Răspunsul unei salvări înlocuiește șablonul din memorie. Ce ai scris între timp în subiect poate fi suprascris. | Litere pierdute la scris rapid. | Preia din răspuns doar numărul reviziei și data. |

Punctele 6, 7 și 8 sunt văzute în cod, nu reproduse.

## Ce încurcă la folosire

- **Trei feluri de setări sunt amestecate.** Bara de sus are opt acțiuni, sub ea sunt subiectul, emoji, variabilele și previzualizarea de inbox, apoi trei coloane. Pe pagină sunt 79 de butoane, dintre care 38 sub 24 px.
- **Coloana din stânga are cinci roluri:** identitate, UTM, blocuri noi, structură, șabloane rapide. Structura emailului, partea cea mai folosită, e sub zece butoane de adăugare.
- **Un bloc nou apare mereu jos**, deasupra subsolului, nu după blocul selectat. Apoi trebuie urcat pas cu pas.
- **Textul nu se scrie direct pe email**, doar în panoul din dreapta.
- **Cele trei coloane nu au derulare separată.** Când cobori la ultimul bloc, câmpurile lui rămân sus.
- **Pe telefon**, emailul începe la aproape 2.100 px de la începutul paginii.
- **Tastatura nu ajunge la blocuri.** Nici blocurile din email, nici rândurile din structură nu pot primi focus. Ordinea se schimbă cu mouse-ul sau cu săgeți mici.
- **Filele se taie la 1280 px** („Previzualiza HTML”), iar etichetele se rup pe două rânduri.
- **Termeni pentru programatori:** Previzualizare HTML, Cod MJML, CTA, SKU, Tag UTM, email REAL.

## Propunerea de ecran

1. **Sus, un singur rând:** înapoi, nume, „Salvat la 14:32”, Anulează și Refă, Trimite un test, Publică. Restul (clonare, imagini, cod) intră într-un meniu.
2. **Stânga, îngustă: structura.** Lista blocurilor, cu „+” între ele. Plusul deschide tipurile de blocuri chiar în locul ales.
3. **Centru: emailul.** Ocupă toată înălțimea și se derulează separat. Scrii direct pe el. Comutator Calculator și Telefon.
4. **Dreapta: doar blocul selectat.** Fără selecție, arată setările emailului: subiect, text de lângă subiect, expeditor, culori, UTM.
5. **O singură vedere adevărată.** „Așa ajunge la client” folosește HTML-ul final, același cu cel trimis. Codul MJML rămâne în meniu.
6. **Pe telefon:** vezi emailul, corectezi texte, trimiți un test și publici. Aranjarea blocurilor rămâne pe calculator.

Publicarea devine un pas cu verificări, nu un click: subiect, link de dezabonare, produse în stoc, linkuri goale, imagini fără descriere, mărime sub 102 KB. Fiecare problemă duce la blocul cu pricina.

## Ce ar ajuta vânzările

- **Prețul și stocul se verifică din nou la confirmarea campaniei**, nu doar la inserarea produsului. Un produs cu stoc necunoscut trebuie arătat ca necunoscut. Acum, la unele produse, trece drept disponibil.
- **Produse alese după regulă:** cele mai vândute, reduse acum, din aceeași categorie. Lista se completează singură.
- **Blocuri salvate:** un antet sau un bloc de beneficii folosit în toate emailurile se schimbă o singură dată.
- **Categorii cu imagine** și fără limita fixă de patru.
- **Valoare de rezervă pentru prenume**, vizibilă în editor: „{{first_name}}, lenjerii…” trebuie să arate bine și fără prenume.
- **Rezultate pe bloc**, după ce trimiterea reală pornește: ce butoane și produse au primit clickuri.

## Ordinea recomandată

1. **Siguranță:** defectele 1–8. Nu schimbă aspectul ecranului.
2. **Ecranul nou:** rândul de sus, structura cu „+”, derulare separată, setările emailului în dreapta.
3. **Publicare cu verificări** și texte de pornire fără promisiuni.
4. **Scris direct pe email**, tastatură, varianta de telefon.
5. **Produse după regulă, blocuri salvate, rezultate pe bloc.** Au nevoie și de backend.

Prima etapă e bine să fie gata înainte de o campanie reală făcută în Studio.
