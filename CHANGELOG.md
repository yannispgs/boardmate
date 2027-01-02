# Changelog

## [1.17.0](https://github.com/yannispgs/boardmate/compare/v1.16.0...v1.17.0) (2027-01-02)


### Features

* **boardgames:** search, filter and sort the list of games ([#313](https://github.com/yannispgs/boardmate/issues/313)) ([737e864](https://github.com/yannispgs/boardmate/commit/737e8641e038d448c17d164ce744929e8b27ec4c))
* **stats:** leave cooperative games out of the general win rate ([#310](https://github.com/yannispgs/boardmate/issues/310)) ([9954263](https://github.com/yannispgs/boardmate/commit/99542639a92359dde6b0ba4112aaac906d6774aa))


### Bug Fixes

* **play:** hold the clock while a manche's points are written down ([#311](https://github.com/yannispgs/boardmate/issues/311)) ([7f1c73c](https://github.com/yannispgs/boardmate/commit/7f1c73c60c1d779d56f5c18a6196d62652a3bf12))
* **security:** keep the app out of search engines ([#309](https://github.com/yannispgs/boardmate/issues/309)) ([9097c26](https://github.com/yannispgs/boardmate/commit/9097c260cab5aeb59adf9bd2f527d71c11289e56))

## [1.16.0](https://github.com/yannispgs/boardmate/compare/v1.15.1...v1.16.0) (2027-01-02)


### Features

* **cerbere:** add Cerbère, a game won by a camp ([#308](https://github.com/yannispgs/boardmate/issues/308)) ([c07ccd7](https://github.com/yannispgs/boardmate/commit/c07ccd72d27cc127028b8e0a1b8072ab060c70e8))
* **code-names:** add the game, always played in two teams of any size ([#307](https://github.com/yannispgs/boardmate/issues/307)) ([893e8b6](https://github.com/yannispgs/boardmate/commit/893e8b66120b2b4d7a548be02cbc567486b8f914))
* **everdell:** follow each player's season and hand out events ([#303](https://github.com/yannispgs/boardmate/issues/303)) ([56ef3f0](https://github.com/yannispgs/boardmate/commit/56ef3f06b9e856edc05a85e80408121296947a3e))
* **pandemic:** add Pandemic to the catalogue ([#306](https://github.com/yannispgs/boardmate/issues/306)) ([bf73f37](https://github.com/yannispgs/boardmate/commit/bf73f37883444a06925ab3df82c875b11f324723))
* **stats:** compare the table's scores and times with past parties ([#304](https://github.com/yannispgs/boardmate/issues/304)) ([f6fc78d](https://github.com/yannispgs/boardmate/commit/f6fc78d072350b21151334e148d23b71645cf573))

## [1.15.1](https://github.com/yannispgs/boardmate/compare/v1.15.0...v1.15.1) (2027-01-02)


### Bug Fixes

* **games:** crown only the tie-break winner on the score sheet ([#301](https://github.com/yannispgs/boardmate/issues/301)) ([0a02514](https://github.com/yannispgs/boardmate/commit/0a02514621f6df5db26a7c04bb22fd293de4e8f5))

## [1.15.0](https://github.com/yannispgs/boardmate/compare/v1.14.0...v1.15.0) (2027-01-02)


### Features

* **update-banner:** offer to reload after a release, and keep what was being typed ([#299](https://github.com/yannispgs/boardmate/issues/299)) ([2461c22](https://github.com/yannispgs/boardmate/commit/2461c22d71c0175eaa352d91caf527bec67b83a6))

## [1.14.0](https://github.com/yannispgs/boardmate/compare/v1.13.0...v1.14.0) (2026-12-30)


### Features

* **account:** verify both codes in one submission ([#290](https://github.com/yannispgs/boardmate/issues/290)) ([44e5979](https://github.com/yannispgs/boardmate/commit/44e5979500edb50e0e0f7b71326c2876002af9fd))
* **départage:** départager sur une ligne de la feuille de score (Théories de Darwin) ([#260](https://github.com/yannispgs/boardmate/issues/260)) ([550ea5f](https://github.com/yannispgs/boardmate/commit/550ea5f8abeabb49633c61e2dd48944381f8ce04))
* **fin de partie:** corriger la date et la durée d'une partie terminée ([#255](https://github.com/yannispgs/boardmate/issues/255)) ([e367757](https://github.com/yannispgs/boardmate/commit/e3677572d74002eedb77f5d9755acb04322ef803))
* handle connection loss ([#277](https://github.com/yannispgs/boardmate/issues/277)) ([95b719c](https://github.com/yannispgs/boardmate/commit/95b719c127a84b499c042a73792f460821db6933))
* **jeux:** Sur les traces de Darwin et son extension Correspondances ([#257](https://github.com/yannispgs/boardmate/issues/257)) ([11efc0d](https://github.com/yannispgs/boardmate/commit/11efc0d0f2bb6c5b2af0627e5cccfcdb7257110b))
* **security:** e-mail the owner when the CSP blocks something ([#294](https://github.com/yannispgs/boardmate/issues/294)) ([55f761f](https://github.com/yannispgs/boardmate/commit/55f761fe13b079275ba27cfa8a90ff42818c4e95))
* **security:** enforce the Content-Security-Policy ([#289](https://github.com/yannispgs/boardmate/issues/289)) ([ed006a7](https://github.com/yannispgs/boardmate/commit/ed006a704537283a020023fa7fb911eb6003820b))
* **security:** send HTTP security headers, CSP in report-only mode ([#268](https://github.com/yannispgs/boardmate/issues/268)) ([d083f34](https://github.com/yannispgs/boardmate/commit/d083f34bd56cc31d824af80cb32099b690153f8e))
* show plain error pages and send the details to the server logs ([#271](https://github.com/yannispgs/boardmate/issues/271)) ([5c7ba52](https://github.com/yannispgs/boardmate/commit/5c7ba52670e593d945b507c033acf7cc76a0cd6d))


### Bug Fixes

* **admin:** create a role and its permissions in one call ([#287](https://github.com/yannispgs/boardmate/issues/287)) ([fa51a9b](https://github.com/yannispgs/boardmate/commit/fa51a9b4fb33688a15fcda45a4d9a9ad4056600c))
* **admin:** refuse to save a role from an outdated reading ([#288](https://github.com/yannispgs/boardmate/issues/288)) ([e2e707f](https://github.com/yannispgs/boardmate/commit/e2e707f419b70bdd596d9c997a7721fedecf4a45))
* **auth:** read the simulated view only when signed in ([#293](https://github.com/yannispgs/boardmate/issues/293)) ([74683eb](https://github.com/yannispgs/boardmate/commit/74683ebd88847e3fed8767db5cb9017f268bdf38))
* **auth:** treat the per-address mail pause as a sent code ([#285](https://github.com/yannispgs/boardmate/issues/285)) ([13f0094](https://github.com/yannispgs/boardmate/commit/13f0094e5c0d1889803321f0a8bc495a57e9c311))
* **boardgames:** discard a logo upload cancelled midway ([#267](https://github.com/yannispgs/boardmate/issues/267)) ([fba2df8](https://github.com/yannispgs/boardmate/commit/fba2df87b212180b82db1ab3397def6f4ab728a1))
* **deps:** update nodemailer to 11.4.1 for four advisories ([#284](https://github.com/yannispgs/boardmate/issues/284)) ([f87dcd9](https://github.com/yannispgs/boardmate/commit/f87dcd9504460ea05063f8e5f84f740b27fc6104))
* **e2e:** ramener la liste en haut avant le glissé tactile de player-order ([#259](https://github.com/yannispgs/boardmate/issues/259)) ([3891983](https://github.com/yannispgs/boardmate/commit/38919833b611bcaa71b5f4ef52bd860087ec704e))
* fade the player strip to the play screen's dark background ([#278](https://github.com/yannispgs/boardmate/issues/278)) ([965958d](https://github.com/yannispgs/boardmate/commit/965958d4c2dab461e484effe472a79db46a0a129))
* **games:** record a turn once, all or nothing ([#279](https://github.com/yannispgs/boardmate/issues/279)) ([9d4c929](https://github.com/yannispgs/boardmate/commit/9d4c9292a2228667626eb96ea19ee929febf15d0))
* garder le départage d'une partie de Phase 10 corrigée ([#273](https://github.com/yannispgs/boardmate/issues/273)) ([45c1c55](https://github.com/yannispgs/boardmate/commit/45c1c55dfc519c1e6f28662de816fa8a37243061))
* keep a player lower down out of a laddered game's tie-break ([#283](https://github.com/yannispgs/boardmate/issues/283)) ([6e24627](https://github.com/yannispgs/boardmate/commit/6e246274c005dc7bc788f06d7e1340dfc27dc181))
* **play:** count phases, stages, dice and stops once ([#281](https://github.com/yannispgs/boardmate/issues/281)) ([d6802f9](https://github.com/yannispgs/boardmate/commit/d6802f98a201929d29de5a5add4c4d9b9a91761e))
* propose the team the phases put ahead in a finished game ([#276](https://github.com/yannispgs/boardmate/issues/276)) ([7e5ac95](https://github.com/yannispgs/boardmate/commit/7e5ac956c6b4d7bf29361eabe401be6b2da825a7))
* **security:** close the account and access flaws ([#274](https://github.com/yannispgs/boardmate/issues/274)) ([e99ca22](https://github.com/yannispgs/boardmate/commit/e99ca226bafd741f53cb1fd3d79fe33bc1523a43))
* **security:** close two database functions the app no longer calls ([#280](https://github.com/yannispgs/boardmate/issues/280)) ([3becb32](https://github.com/yannispgs/boardmate/commit/3becb32a11c83fb69f4a2d5297bbdb59b330e305))
* **security:** guard logos, scenarios and finished games ([#275](https://github.com/yannispgs/boardmate/issues/275)) ([d0baf6c](https://github.com/yannispgs/boardmate/commit/d0baf6cba9ab2f535b5650d60302a8009f1fb8f7))
* **security:** let nobody give a right they do not hold ([#286](https://github.com/yannispgs/boardmate/issues/286)) ([b6a03c9](https://github.com/yannispgs/boardmate/commit/b6a03c96bce3e50d38f5005f00335a51a863f809))

## [1.13.0](https://github.com/yannispgs/boardmate/compare/v1.12.0...v1.13.0) (2026-12-25)


### Features

* **everdell:** « Passe » sur une seule génération ([c59f012](https://github.com/yannispgs/boardmate/commit/c59f012387c1f653ab2f93bdc013bccadadbf3d8))
* **fin de partie:** garder le minuteur pour la configuration par défaut ou en créer une ([1a8ca7b](https://github.com/yannispgs/boardmate/commit/1a8ca7ba5002db7f55ccbeff1aef1c85833c4dbd))
* **jeux:** Everdell ([#251](https://github.com/yannispgs/boardmate/issues/251)) ([9c55b78](https://github.com/yannispgs/boardmate/commit/9c55b784d5461e56da887f86db54b92c2427198a))
* mode « par équipes » (XvsX), stats et records à part ([#247](https://github.com/yannispgs/boardmate/issues/247)) ([777b660](https://github.com/yannispgs/boardmate/commit/777b6602513e00b13d4da3f339dc8625e73ab408))
* **sécurité:** journal des connexions, crochet de connexion et incidents ([#242](https://github.com/yannispgs/boardmate/issues/242)) ([4ccd254](https://github.com/yannispgs/boardmate/commit/4ccd2544c1d208ac079cfc6f1c33854476be1c14))
* **stats:** masquer les statistiques de pause ([#252](https://github.com/yannispgs/boardmate/issues/252)) ([4c4e15d](https://github.com/yannispgs/boardmate/commit/4c4e15d33e99dccb768d5352158bff8d813ff4b4))


### Bug Fixes

* **enchaînement:** prévenir qu'une partie par équipes repart en classique ([#248](https://github.com/yannispgs/boardmate/issues/248)) ([80f4ac6](https://github.com/yannispgs/boardmate/commit/80f4ac613dd1a28567d6cd49c4d62593a38c3813))

## [1.12.0](https://github.com/yannispgs/boardmate/compare/v1.11.1...v1.12.0) (2026-12-12)


### Features

* **account:** « Mon compte » page ([#238](https://github.com/yannispgs/boardmate/issues/238)) ([553b510](https://github.com/yannispgs/boardmate/commit/553b510a4817bdc140b547a6c35d84f1a82f8323))
* **boardgames:** a tour count per number of players ([#225](https://github.com/yannispgs/boardmate/issues/225)) ([af18784](https://github.com/yannispgs/boardmate/commit/af18784de9fd97ea4185c8bbd4a94c850d77afec))
* **mcp:** read Boardmate from Claude through an MCP connector ([#236](https://github.com/yannispgs/boardmate/issues/236)) ([bf55c26](https://github.com/yannispgs/boardmate/commit/bf55c26128065a1de0dcc2dcbb37ee5efe3ddcde))
* **play:** « Terminer la partie » stops the party, the points are counted after ([#230](https://github.com/yannispgs/boardmate/issues/230)) ([dd7f914](https://github.com/yannispgs/boardmate/commit/dd7f914664fb74d22c92a3dc4f52bb5ca6609dd4))
* **play:** a preparation phase, with the setup steps from the FAQ ([#226](https://github.com/yannispgs/boardmate/issues/226)) ([c1b0e7e](https://github.com/yannispgs/boardmate/commit/c1b0e7e2a11ed6a2113c09502f3e75ac72d92bf1))
* **players:** rename a player in place ([#218](https://github.com/yannispgs/boardmate/issues/218)) ([51be283](https://github.com/yannispgs/boardmate/commit/51be283158bdca570bb3070aa56c1310fe30b2fa))
* **play:** hand a mistaken turn back with a held « Tour précédent » ([#217](https://github.com/yannispgs/boardmate/issues/217)) ([4c80fb6](https://github.com/yannispgs/boardmate/commit/4c80fb6870a9589089ba9a70594a3ce23ee58392))
* **play:** offer the party's timer settings to its configuration ([#219](https://github.com/yannispgs/boardmate/issues/219)) ([32cc3b7](https://github.com/yannispgs/boardmate/commit/32cc3b740f4f892f0a9dc1af30bfddbc46f59f71))
* **recap:** place each player among every player's past parties ([#233](https://github.com/yannispgs/boardmate/issues/233)) ([43e5505](https://github.com/yannispgs/boardmate/commit/43e5505e9f75f2866c4e050f682d050214dfc733))


### Bug Fixes

* **auth:** the sign-in link only sends back to a page of the site ([#229](https://github.com/yannispgs/boardmate/issues/229)) ([20959fe](https://github.com/yannispgs/boardmate/commit/20959fe02c32edae4712ca7ee0dded9a6e23e629))
* **play:** catch up on missed live changes and keep the score sheet with its phone ([#237](https://github.com/yannispgs/boardmate/issues/237)) ([ba7da8b](https://github.com/yannispgs/boardmate/commit/ba7da8bef60aae266fc42a669c35a9188117e84b))
* **play:** follow a party by the status stored, not the one a change carried ([#232](https://github.com/yannispgs/boardmate/issues/232)) ([bc02f61](https://github.com/yannispgs/boardmate/commit/bc02f617495ac04d0639bd7762d2a23633598a8f))
* **recap:** a run of identical figures is « comme ses N autres », not « 1ʳᵉ » ([#235](https://github.com/yannispgs/boardmate/issues/235)) ([9a03184](https://github.com/yannispgs/boardmate/commit/9a03184cab2489c782765e8436ea10c83aa3003c))
* **recap:** a taller, outlined cursor that stands out of the amber dots ([#234](https://github.com/yannispgs/boardmate/issues/234)) ([b580c3a](https://github.com/yannispgs/boardmate/commit/b580c3a699defbcd7e44cbf01c921f3959ac7767))

## [1.11.1](https://github.com/yannispgs/boardmate/compare/v1.11.0...v1.11.1) (2026-12-02)


### Bug Fixes

* **boardgames:** move the tab and its skeleton on the press, not the router ([#215](https://github.com/yannispgs/boardmate/issues/215)) ([fc6ca70](https://github.com/yannispgs/boardmate/commit/fc6ca70f032a048bb057e97884dc6f5570c45555))
* point a tap on the locked goal line to the manche correction ([#213](https://github.com/yannispgs/boardmate/issues/213)) ([af397e0](https://github.com/yannispgs/boardmate/commit/af397e03c0c4a64be3dc01b6048550c55599693c))
* reopen a scored goal tile during the game ([#211](https://github.com/yannispgs/boardmate/issues/211)) ([299aff8](https://github.com/yannispgs/boardmate/commit/299aff8f730bee8fda29f8b044dd92ebe77e1b98))

## [1.11.0](https://github.com/yannispgs/boardmate/compare/v1.10.0...v1.11.0) (2026-12-02)


### Features

* ask before the back button takes the score form away ([1bff3f2](https://github.com/yannispgs/boardmate/commit/1bff3f246ba291d089bfc09f0efc1b013d51eea2))
* bring the timer settings back, under the countdown ([5f4bb40](https://github.com/yannispgs/boardmate/commit/5f4bb40aa34db85b698c83bb1a37f863704cd17d))
* change who plays the next party when chaining ([9882ac7](https://github.com/yannispgs/boardmate/commit/9882ac773126cdc79be313bccac5cf4ae241c4f6))
* choose the next party's players and first player when chaining ([97a3029](https://github.com/yannispgs/boardmate/commit/97a302994abc4a791e03324314e333394fa1f586))
* draw the next party's first player when chaining ([c88831d](https://github.com/yannispgs/boardmate/commit/c88831d602ecef61fac6a5e6ad053a8bf8f4e241))
* let the minus steps run a countdown into overtime ([bc0a5d0](https://github.com/yannispgs/boardmate/commit/bc0a5d055ea07fc8169c509c20f79b0f0412af54))
* lift a picked player after half a second's hold ([4eb8fac](https://github.com/yannispgs/boardmate/commit/4eb8fac30f7002c18a5f806f51e56a4283538b14))
* open each Luz donne on the deal, and call the trick phase « Plis » ([a473d24](https://github.com/yannispgs/boardmate/commit/a473d2489f09f5729d72372bd42993e6203b0e73))
* open each Luz donne on the deal, and call the trick phase « Plis » ([d993a8e](https://github.com/yannispgs/boardmate/commit/d993a8e964d07f0231ddca037cd7ef98c1785915))
* rank the duos of a pair-scored game, and tab its stats ([d26c6de](https://github.com/yannispgs/boardmate/commit/d26c6def6259be8508a88f24503e4dce511ec970))
* rank the duos of a pair-scored game, and tab its stats ([c338e55](https://github.com/yannispgs/boardmate/commit/c338e552f83ecf35196431e1ccafec5445b1e0fc))
* reorder the picked players by holding and dragging a card ([38eecad](https://github.com/yannispgs/boardmate/commit/38eecad1e4a9cf74ee94d8909aaa4a3652db6c71))
* reorder the players, and change them when chaining a party ([4c9f908](https://github.com/yannispgs/boardmate/commit/4c9f908e5534455a182c416577b0afe712dd7995))
* say in red that leaving loses the score sheet ([ce3f8ac](https://github.com/yannispgs/boardmate/commit/ce3f8ac141d08373e32a62eb338b22f371a067f8))
* scroll the player list slower, the nearer the edge the faster ([779f2a7](https://github.com/yannispgs/boardmate/commit/779f2a7f8c7c1f4fd506839d5472dffb9e98c70d))
* set the clock beside the disc, and the timer for this party only ([b9a884a](https://github.com/yannispgs/boardmate/commit/b9a884af1e92caca091cad1d0d46abe4f719a47d))
* set the clock by hand, and the timer for this party only ([df4f1fa](https://github.com/yannispgs/boardmate/commit/df4f1fa244a34e652589686fdfa30f44b9c1b083))


### Bug Fixes

* explain an empty neighbours tab ([7da729a](https://github.com/yannispgs/boardmate/commit/7da729a8f9e60a4309ac829cc2c5aa8758f15384))
* flag a duo only when it stands alone, and keep the neighbour tip's spaces ([571f460](https://github.com/yannispgs/boardmate/commit/571f460a9b33617cda7893d9282c44235f6aa5e3))
* give the timer settings chip its own room under the clock ([9fca989](https://github.com/yannispgs/boardmate/commit/9fca9894f6912b3a168c02d32592543c341ef827))
* key each tied player by id, two may share a name ([f2108e2](https://github.com/yannispgs/boardmate/commit/f2108e213735e7bf072e068a03200e712b310d68))
* name every player tied on a party's worst manche, or none when most share it ([8e1d7c2](https://github.com/yannispgs/boardmate/commit/8e1d7c2611bfa04fd31fdb5ebe0488c54a0427cf))
* name every player tied on a party's worst manche, or none when most share it ([78f59ea](https://github.com/yannispgs/boardmate/commit/78f59ea94dce13b3c34d7a32f4e0739da1a8cba2))
* offer the take-over on time, and leave one back press behind the recap ([d8832d9](https://github.com/yannispgs/boardmate/commit/d8832d95d1ecc83da1a883a7610690fa933cdf18))
* record a party's scores before closing it, held by one phone ([2b0480e](https://github.com/yannispgs/boardmate/commit/2b0480ed907421459fc878db15a49e3305acad03))
* record a party's scores before closing it, held by one phone ([d4470b6](https://github.com/yannispgs/boardmate/commit/d4470b65e8698da36fb8ac39d5e794250a765965))
* record the turn a game ends on ([406f017](https://github.com/yannispgs/boardmate/commit/406f01798aadd5069649e8a5434488d149ee4871))
* record the turn a game ends on ([620416f](https://github.com/yannispgs/boardmate/commit/620416ffb9b00fdfee523b0d37c8821a4b3ba0b6))
* settle the closing turn's checks ([33c103c](https://github.com/yannispgs/boardmate/commit/33c103c2ed4b44feaf79da5ffe7e11e3822041f1))

## [1.10.0](https://github.com/yannispgs/boardmate/compare/v1.9.0...v1.10.0) (2026-11-02)


### Features

* add Luz, a trick-taking game scored on bets donne by donne ([6411a4d](https://github.com/yannispgs/boardmate/commit/6411a4d5a0b4ef9717d51c5a665c69a950055154))
* add Luz, a trick-taking game scored on bets donne by donne ([11c754e](https://github.com/yannispgs/boardmate/commit/11c754e212098107e93c36cca78afc3a35dabf13))
* correct a Luz donne from a finished party, safety token and all ([c90b338](https://github.com/yannispgs/boardmate/commit/c90b338b9af58b89a250aa2ae6d97424179ac369))
* correct the scores of a finished party played in manches ([774f67b](https://github.com/yannispgs/boardmate/commit/774f67b65da8e5a8159ef4ff6381998074dd010a))
* count Symbiose card by card on a 2x4 grid laid out like the mare ([4bbe58e](https://github.com/yannispgs/boardmate/commit/4bbe58ef5028d9406e39e26a2cf512da5c63df1d))
* count Symbiose card by card on a 2x4 grid laid out like the mare ([16c80af](https://github.com/yannispgs/boardmate/commit/16c80afa91a307c9e2406f2da434114cd4686770))
* draw score curves below zero on the evolution chart ([63751fb](https://github.com/yannispgs/boardmate/commit/63751fb02cbe455c73be7f0943f0863c0c10490f))
* drop the outline round Symbiose's end zones ([72177b3](https://github.com/yannispgs/boardmate/commit/72177b3e772f78b7ac48dc9f0f45324cb5acef43))
* keep the final standings for the reveal once the last manche is in ([442ad58](https://github.com/yannispgs/boardmate/commit/442ad58856664d2e20b1ad2a1dedff1280547e87))
* list a Luz donne's points lowest first on the wheel ([eb9c059](https://github.com/yannispgs/boardmate/commit/eb9c059d44cd8189de6663f1272f847c9a06e5b3))
* name a game's manches and set how many it lasts from its settings ([d3ec36a](https://github.com/yannispgs/boardmate/commit/d3ec36a72b4d213f5fa95438b7c92570983bd83a))
* play a Luz donne in two phases, the bets then the tricks ([afa01c9](https://github.com/yannispgs/boardmate/commit/afa01c9d68c437f331b6ffac32d1dab21e97cba4))
* put the player's name beside Symbiose's boxes ([2340c23](https://github.com/yannispgs/boardmate/commit/2340c236d354f9a3b2052a31d9859547ba673f94))

## [1.9.0](https://github.com/yannispgs/boardmate/compare/v1.8.0...v1.9.0) (2026-10-31)


### Features

* add a bottom tab bar and rebuild the home page around running games ([0e382c3](https://github.com/yannispgs/boardmate/commit/0e382c3371bbdae5be62e74ec99fdb07981d35c2))
* add a bottom tab bar and rebuild the home page around running games ([0aea7f1](https://github.com/yannispgs/boardmate/commit/0aea7f16b86858482daa56f61b70ca803f1770ac))
* cap a Phase 10 manche at the 190 points a hand can hold ([dcb91d4](https://github.com/yannispgs/boardmate/commit/dcb91d443789f92ea2fae009a91b7ce83dc921d6))
* hold a Phase 10 player without his phase down to a whole hand ([3261ca9](https://github.com/yannispgs/boardmate/commit/3261ca9d7a1f251164ad5089de802574694c2030))
* nudge a finished Phase 10 manche's points by fives instead of typing them ([c9fefcf](https://github.com/yannispgs/boardmate/commit/c9fefcfbfee23979c861b3c6a321ba4254087092))
* open a finished Phase 10 night's grid on one manche per phase ([1a1546e](https://github.com/yannispgs/boardmate/commit/1a1546e532d128a34608fa85d35f2e2760e46d5e))
* pick a finished Phase 10 manche's points on a scroll wheel ([c10a824](https://github.com/yannispgs/boardmate/commit/c10a8242017296092838878b06c1422bcb55e1d2))
* play Phase 10, climbing its phases manche by manche ([c47677d](https://github.com/yannispgs/boardmate/commit/c47677d1f5b16abffe0b02eb85cc7183493ffe8d))
* play Phase 10, climbing its phases manche by manche ([1579957](https://github.com/yannispgs/boardmate/commit/1579957a72d705fc2b7abe194327e1c38225f007))
* set a finished Phase 10 manche's points in a dialog over the grid ([72f8bb6](https://github.com/yannispgs/boardmate/commit/72f8bb69ddbc6e29e197f688a2ae4e9bb66a6d0e))
* show Phase 10's manches one by one, and record a finished night either way ([c88542d](https://github.com/yannispgs/boardmate/commit/c88542d73b044d33737d37a66cd5990dac992e96))
* tick under the thumb as the wheel goes by each value ([42f1b9a](https://github.com/yannispgs/boardmate/commit/42f1b9a692a6bcd8b5c43565710abf7b3dd19591))
* type a finished Phase 10 night's manches as one compact grid ([d3e3772](https://github.com/yannispgs/boardmate/commit/d3e3772f121a2acba2594db50680ec7af3a6353f))


### Bug Fixes

* bring the wheel to rest on its values itself, not through CSS snapping ([50ed9c7](https://github.com/yannispgs/boardmate/commit/50ed9c7bdd51e65ae150db0bc3c4d32baa6468a1))
* drop the wheel's haptic tick ([957a74e](https://github.com/yannispgs/boardmate/commit/957a74e172a4b1208c40061b99a74d5f66972125))
* even out the gaps between the wheel's values ([e0dd6b6](https://github.com/yannispgs/boardmate/commit/e0dd6b676136693cc8fa70e85be082f3d1b67bac))
* keep the manche controls right under the clock ([ce4a1a5](https://github.com/yannispgs/boardmate/commit/ce4a1a5e27292637bb82ded037eb0934b4a5b8de))
* leave a finished Phase 10 night's cells empty until they are set ([dbf4e41](https://github.com/yannispgs/boardmate/commit/dbf4e416a6e7a5800bbe3f6c40b1460de5e76ebe))
* name Phase 10's ninth phase a pair, and prove its stopwatch can be corrected ([6c82f6b](https://github.com/yannispgs/boardmate/commit/6c82f6b3708224b9c1998f111999b5ef3869c867))
* set the wheel squarely on a value once a fast flick stops ([549a7ef](https://github.com/yannispgs/boardmate/commit/549a7ef6a842a81ab9161487f0a0a4a69ac62073))

## [1.8.0](https://github.com/yannispgs/boardmate/compare/v1.7.0...v1.8.0) (2026-10-17)


### Features

* choose each phase's clock from the game's settings ([78cee68](https://github.com/yannispgs/boardmate/commit/78cee682eff8ae89c7f9cb9a2ba8d157e09d1d3f))
* choose each phase's clock from the game's settings ([b87a756](https://github.com/yannispgs/boardmate/commit/b87a7565a35e3a09a351a1efd9f287dfc7b5eeca))
* correct the scores of a finished party ([60fce13](https://github.com/yannispgs/boardmate/commit/60fce1300206e514d0a1a657f8798bb728507ac6))
* correct the scores of a finished party ([87174b1](https://github.com/yannispgs/boardmate/commit/87174b18d8ffceda9470cc4ce64af765a891818d))


### Bug Fixes

* count overtime only against a countdown the table could see ([dd7307a](https://github.com/yannispgs/boardmate/commit/dd7307ae2dbb44d89a06964269ca240758c6ebb7))
* keep the party panel in place when the players' recap arrives ([cd1f88c](https://github.com/yannispgs/boardmate/commit/cd1f88ca238ce5343192c08cdb109fc8281652ac))
* keep the party panel in place when the players' recap arrives ([be446a3](https://github.com/yannispgs/boardmate/commit/be446a3dafab450e140c9777fef31abf91a19bff))
* stop resetting the new-game recap over what the table typed ([c6aa791](https://github.com/yannispgs/boardmate/commit/c6aa7916688967d05e7ba72c412fff7fd9bb3368))

## [1.7.0](https://github.com/yannispgs/boardmate/compare/v1.6.1...v1.7.0) (2026-09-28)


### Features

* land on the home screen when a simulated view starts ([b2db82e](https://github.com/yannispgs/boardmate/commit/b2db82e63acb923c3637608518d4bf42507bc4d2))
* name the ends of the position bar instead of printing an index ([97f53c5](https://github.com/yannispgs/boardmate/commit/97f53c5cb7e23a6424580d2daf303f7b11a9d4a0))
* offer only the scenario controls the account may use ([99b5a3f](https://github.com/yannispgs/boardmate/commit/99b5a3fb5b55e7cb4f92982282abd2496e3870b4))
* offer only the write controls the account may use ([dee7aa7](https://github.com/yannispgs/boardmate/commit/dee7aa7c07da4ecec87440fd346ca82256992012))
* offer only the write controls the account may use ([730cb10](https://github.com/yannispgs/boardmate/commit/730cb10e042485f7a3d9d40211973322e2693861))
* record every modification in a history the administration can read ([e3bc6b7](https://github.com/yannispgs/boardmate/commit/e3bc6b7b76bffe1c84da1ba28076bc2e3ac84be6))
* record every modification in a history the administration can read ([5ae0e62](https://github.com/yannispgs/boardmate/commit/5ae0e625082bba7e69bc3be291d10f634b21e862))
* return to the Rôles tab when a simulated view ends ([9ca665b](https://github.com/yannispgs/boardmate/commit/9ca665b12c2d58e42595e1df3db6ab6bd49669fa))
* say what the percentage above the first bar counts ([b3449e9](https://github.com/yannispgs/boardmate/commit/b3449e9cec1da512fea78d109d4d615b6e8895c5))
* see the application as a role, without becoming somebody else ([4612a6d](https://github.com/yannispgs/boardmate/commit/4612a6d8a8006aeeb04714ca1b1bab71d173f9ad))
* see the application as a role, without becoming somebody else ([94b699b](https://github.com/yannispgs/boardmate/commit/94b699b74e9c7509ac5b3d04cbc6bca335f12f31))
* show a player's position on each game of their own sheet ([852f1f7](https://github.com/yannispgs/boardmate/commit/852f1f7a3ff46bdde4ff398d2a16a1fc26dd5fbc))
* show where each player tends to finish on a game's stats ([d0fb12a](https://github.com/yannispgs/boardmate/commit/d0fb12a9447af53dfa40f65a0ecf177ec98e9e66))
* show where each player tends to finish on a game's stats ([b1925b9](https://github.com/yannispgs/boardmate/commit/b1925b936e4770dcf8c63a4982bc28b0a87a1020))
* title a simulation after the roles it looked through ([5c63743](https://github.com/yannispgs/boardmate/commit/5c63743816f0b78627ef19b37d0e852ffb2d2084))
* withhold the roles and accounts tabs instead of explaining them away ([e0f76f3](https://github.com/yannispgs/boardmate/commit/e0f76f3c7aaecda9fc0f21b561c4f9b11fd27129))


### Bug Fixes

* withhold the scenario copy from an account that may not author one ([47c9c59](https://github.com/yannispgs/boardmate/commit/47c9c5960b4a599385ff8185d7e46a8d2c7a965a))

## [1.6.1](https://github.com/yannispgs/boardmate/compare/v1.6.0...v1.6.1) (2026-09-11)


### Bug Fixes

* gate the phase times behind the game permissions ([db78d00](https://github.com/yannispgs/boardmate/commit/db78d00a5a5dfa1590c38daa0df9be06454e97a8))
* gate the phase times behind the game permissions ([67e50a3](https://github.com/yannispgs/boardmate/commit/67e50a398bebd6bd1e3ac4720bbe58c606b589ea))

## [1.6.0](https://github.com/yannispgs/boardmate/compare/v1.5.0...v1.6.0) (2026-09-10)


### Features

* ask who won when a finished game ends level ([7020ce5](https://github.com/yannispgs/boardmate/commit/7020ce50c762c9a0e88c1b1a9caeb427f2871932))
* colour the time index on the end-of-game recap ([bf4563f](https://github.com/yannispgs/boardmate/commit/bf4563fee20de5b37b22d7db886c4a414d3931cb))
* cross the two clocks, and announce a stage without a card ([197fafc](https://github.com/yannispgs/boardmate/commit/197fafcca4e82a5b3a084ed26698939377f0cc30))
* fade the moments that are rare, announce the change of generation ([a57b6e4](https://github.com/yannispgs/boardmate/commit/a57b6e48463db8521464c295bbcfb72962cc2204))
* fondus sur les moments rares, carton de changement de génération ([9466d2d](https://github.com/yannispgs/boardmate/commit/9466d2d30d935318210d810b58b9d4d4f4fc85b3))
* lire une partie dans les mots du jeu auquel on a joué ([342fcb6](https://github.com/yannispgs/boardmate/commit/342fcb61f8616b167b13d0baaa37afd61fba7bfc))
* make chaining parties a setting of the boardgame ([b16f54e](https://github.com/yannispgs/boardmate/commit/b16f54e339d6e9ae19467d1c916c193ba3a0970e))
* make chaining parties a setting of the boardgame ([e34f805](https://github.com/yannispgs/boardmate/commit/e34f8057d910039c89c426a6003bdce526589a36))
* make the stage-change wait a per-game setting, a minute by default ([e7087d9](https://github.com/yannispgs/boardmate/commit/e7087d944355d2f8be9538e968bb1846a06b8f72))
* name the two ends of a player's history, and rank before ten parties ([672e6c7](https://github.com/yannispgs/boardmate/commit/672e6c7b1a092f8abf1f247cc3c7f10118e776a7))
* offer the next deal only while the table is still sat down ([f46200c](https://github.com/yannispgs/boardmate/commit/f46200ce012be680e8b9cd0632c203b6815233dc))
* order the player recap by finish and paint each standing ([e3fa0c0](https://github.com/yannispgs/boardmate/commit/e3fa0c07f882f7ca0db3e69db8f980cb0efd9254))
* place the party's figures among the parties before it ([0768d85](https://github.com/yannispgs/boardmate/commit/0768d853ff94321afad2bb9e5de31129470b90b8))
* read a party in the words of the game it was played on ([4f2b0cf](https://github.com/yannispgs/boardmate/commit/4f2b0cf7551f1b0ada55457ceb4583f54eb0dd3d))
* read each player's evening on a bar instead of a card ([9390788](https://github.com/yannispgs/boardmate/commit/939078895c1c5cc7fd298df79ffbcdb16accaebe))
* **recap:** redden the time-share band from the fair share to the monopoly line ([4771ddd](https://github.com/yannispgs/boardmate/commit/4771ddd5ed37c5b53ae3b19b529a9524c2ec8611))
* say « avant celle-ci » and a percentile rather than a quarter ([eeecfb5](https://github.com/yannispgs/boardmate/commit/eeecfb55bb9d159e30d5c3b7ce408e2beaaf35b3))
* sections « la partie » et « les joueurs » en fin de partie ([861180e](https://github.com/yannispgs/boardmate/commit/861180ee255018633de225d04e370934cb659e7b))
* show what the next deal carries before dealing it ([5c00d2b](https://github.com/yannispgs/boardmate/commit/5c00d2b1bbbe9e032dd4519d8030b5db1675a007))
* split the end-of-game screen into « la partie » and « les joueurs » ([76d2042](https://github.com/yannispgs/boardmate/commit/76d2042122324199adadce135cdf68bbac5c248e))
* switch the recap scope with a two-named toggle ([851700c](https://github.com/yannispgs/boardmate/commit/851700c62c3cf259ec64c42b90bd761f7f437dd7))
* tell how long a party lasted when the table stopped ([5967f7a](https://github.com/yannispgs/boardmate/commit/5967f7a1f5fa8886e03a7619b5d36ad4c31fc6ec))
* wash each podium block in its metal, name included ([e5d9976](https://github.com/yannispgs/boardmate/commit/e5d9976905662f7ab59ade9f2e70fc4a7837e91f))
* widen the party bars' basket and say when facts appear ([9926e31](https://github.com/yannispgs/boardmate/commit/9926e3192a8f95fb2dc70533ec2af6ab9d1b11ca))


### Bug Fixes

* announce the generation with &lt;output&gt; rather than a status role ([82f9b3d](https://github.com/yannispgs/boardmate/commit/82f9b3d4cb31d2c879d4ee5ea9dcfa2a6aeb3440))
* crown the tie-break winner alone, and clear the party panel ([394bd3b](https://github.com/yannispgs/boardmate/commit/394bd3b09235bb3c555592959853f0df26260ff3))
* **data:** write Smallworld down where the other games are written down ([e3a2860](https://github.com/yannispgs/boardmate/commit/e3a2860df386a6b145baf2882f6f6242a3f78ea2))
* drop a retired config option that reads as nothing ([e38e066](https://github.com/yannispgs/boardmate/commit/e38e0666e14581a3d400bbde7c7b827c46492a20))
* end a sheet-scored game on the finished-party screen ([557e59b](https://github.com/yannispgs/boardmate/commit/557e59bc6d68a57699f0c9e8356e147164dbdddc))
* end a sheet-scored game on the finished-party screen ([51a5cb4](https://github.com/yannispgs/boardmate/commit/51a5cb4ce61ff3d76443980c12df62bcfc8e0607))
* file a party keyed in after the fact on the day it was played ([8e03570](https://github.com/yannispgs/boardmate/commit/8e03570aad2cd66d57a353f3061f68d5ac3e1d22))
* file a party keyed in after the fact on the day it was played ([518dc8a](https://github.com/yannispgs/boardmate/commit/518dc8a784ef24da31e5e90ff4de0810c57ad0a2))
* hide the lap count on every game with a fixed lap limit ([821ca88](https://github.com/yannispgs/boardmate/commit/821ca88aa63d959abc766da945855e6ea9a8d7cc))
* keep both clocks mounted so the phase swap stops moving the page ([a9ba18d](https://github.com/yannispgs/boardmate/commit/a9ba18d4223a8a46bd74a8c8fda78bfa077e7a30))
* keep the end-of-game controls above the evening's blocks ([94dd2dd](https://github.com/yannispgs/boardmate/commit/94dd2ddf962b2efe7262dc678e236ae51154dbb5))
* keep the player rows clear of the score handle ([d9e10b9](https://github.com/yannispgs/boardmate/commit/d9e10b9c4d430922ee733b06df78a267cab0e8ac))
* make the spread bar's dots and cursor findable on the dark screen ([e8fffe7](https://github.com/yannispgs/boardmate/commit/e8fffe71a0ef9eb00b8d41d32b3ec6990ad26d0d))
* point every recap bar the same way, good end on the right ([aa1a98e](https://github.com/yannispgs/boardmate/commit/aa1a98e2cb62725dfb7146399264c927d0d58cc5))
* read a shared victory instead of offering it as a third choice ([080d1bd](https://github.com/yannispgs/boardmate/commit/080d1bd009738786a2c9f302242b7c2b9f7cbaf7))
* **recap:** « Part du temps » en indice normalisé sur l'écran de fin de partie ([7cfc573](https://github.com/yannispgs/boardmate/commit/7cfc5734a84ac5f53b81dfe88a1dc0f0b7b48446))
* **recap:** read the end-of-game time share as an index, not a raw percent ([b7e46fd](https://github.com/yannispgs/boardmate/commit/b7e46fd2518cc8d64ef66985db73663ab77897b4))
* **recap:** stop measuring a party that was never timed ([442d9ea](https://github.com/yannispgs/boardmate/commit/442d9eac005e206f41999381250e92f1af9f28a2))
* **recap:** stop measuring a party that was never timed ([b5f0df1](https://github.com/yannispgs/boardmate/commit/b5f0df1aeb699b367ea48afb8230248e32bed465))
* Smallworld déclaré dans les migrations, avec son gabarit de config ([ba0483c](https://github.com/yannispgs/boardmate/commit/ba0483cd2ef3815579a3ef501aa2b19901b2090a))
* start the new stage's clock only once the table has taken it ([84681e0](https://github.com/yannispgs/boardmate/commit/84681e0bcb34698a790d4452c1db7d2092862075))
* **stats:** let the party on screen set the gauge scale ([b1e245d](https://github.com/yannispgs/boardmate/commit/b1e245d787c919d2860afcb64697fdb808541949))

## [1.5.0](https://github.com/yannispgs/boardmate/compare/v1.4.0...v1.5.0) (2026-08-30)


### Features

* add a per-game records page ([7334338](https://github.com/yannispgs/boardmate/commit/73343383818c995a9982739aa8f5f6fa44606761))
* **boardgames:** frame each extension on its own tab ([20c1832](https://github.com/yannispgs/boardmate/commit/20c1832b2e3893ce1f5ee0c313011e0d6153382f))
* **boardgames:** give a game its own page instead of six side doors ([4548649](https://github.com/yannispgs/boardmate/commit/454864946857696161dc4eb98dee1e612c742ae3))
* **boardgames:** give a game its own page instead of six side doors ([38f3451](https://github.com/yannispgs/boardmate/commit/38f345126f5f94969260184381797e807945c15d))
* **boardgames:** say "FAQ" on the button that opens it ([d13e86b](https://github.com/yannispgs/boardmate/commit/d13e86b4fee3a11e745874b4bbc7925f738120c1))
* crown the speed record on a race to a score ([53a931e](https://github.com/yannispgs/boardmate/commit/53a931ef479887120d8312f20842b235193c7b24))
* drop the score distribution on a game that is raced ([ec52888](https://github.com/yannispgs/boardmate/commit/ec52888af90e953e2de27cc8c5ee52471584880f))
* page « records » par jeu ([7a3d56d](https://github.com/yannispgs/boardmate/commit/7a3d56d743a88786a79bbf9b4ddabdc2fb792d02))
* record de rapidité sur une course au score ([4b95798](https://github.com/yannispgs/boardmate/commit/4b95798a55829b19b6160d2a908032e0499b1140))
* **stats:** name the neighbour figures and frame the section ([ba41690](https://github.com/yannispgs/boardmate/commit/ba4169013d1cc5ddfef803edad1067df4508cf4b))
* **stats:** plot how many laps a raced game takes ([bd6d161](https://github.com/yannispgs/boardmate/commit/bd6d161e11fea34b71ef8b6bf4ff929958c49154))
* **stats:** tell what sitting next to a player is worth ([7d6db3a](https://github.com/yannispgs/boardmate/commit/7d6db3a488a9884e99409e8f1f0c1dcea100d08e))
* **stats:** tell what sitting next to a player is worth ([44f6928](https://github.com/yannispgs/boardmate/commit/44f6928ec9463b84d112237ae577c3357bec00ab))


### Bug Fixes

* **boardgames:** answer the press on a tab instead of the server ([56f6349](https://github.com/yannispgs/boardmate/commit/56f6349975e3e991188fb389c398d3e8d5ab8525))
* **boardgames:** keep a game's own name readable on a narrow row ([e963c09](https://github.com/yannispgs/boardmate/commit/e963c093934e4ff2472e5f71c3fc6dcb72cb30ef))
* **records:** let a race keep its laps and nothing else ([39e0735](https://github.com/yannispgs/boardmate/commit/39e073562bf19d0bebc6f7833bc22009a390c8e5))
* **records:** name the finish line so it isn't read as part of the mark ([1fcd6d9](https://github.com/yannispgs/boardmate/commit/1fcd6d975050583bc5a546f7acc76c00990a890e))
* **records:** read the finish lines of a table size climbing ([4b2f55c](https://github.com/yannispgs/boardmate/commit/4b2f55cfa93013fbc6ac3bf1bf1bd36ba9e10f74))

## [1.4.0](https://github.com/yannispgs/boardmate/compare/v1.3.0...v1.4.0) (2026-08-27)


### Features

* **admin:** attribuer un rôle à un compte ([28e6ce0](https://github.com/yannispgs/boardmate/commit/28e6ce000fdb450699c7533eb9887c8526e33154))
* **admin:** hand roles to accounts from the administration screen ([1981343](https://github.com/yannispgs/boardmate/commit/19813437ddb3f8a5661e19a84ac7cf026480906f))
* **boardgames:** chronométrer les tours ou non, et saisir les règles de départage ([dba4172](https://github.com/yannispgs/boardmate/commit/dba41720143eb86227a4b84156852589b7eff6ea))
* **boardgames:** explain every fixed-value field in an info tip ([08d7fd8](https://github.com/yannispgs/boardmate/commit/08d7fd8855310bbbca6fee9cb882d26f532824a1))
* **boardgames:** time the turns or not, and author the tie-break rules ([8825623](https://github.com/yannispgs/boardmate/commit/8825623104a5248d36583b4d65a5896db88bc8f0))
* deal the next party from the score form, without the reveal ([124f522](https://github.com/yannispgs/boardmate/commit/124f522efe0084c03e3a5621a3eee106e049ddf3))
* enchaîner une nouvelle partie depuis la feuille de score ([11169b6](https://github.com/yannispgs/boardmate/commit/11169b61ce993d40c9501cb07efed8617af0d691))
* **feedback:** l'étape de prise en compte de chaque retour ([ac75c82](https://github.com/yannispgs/boardmate/commit/ac75c82f752856038c479fb4af6e8de5d326ee18))
* **feedback:** show where each retour stands ([9b3cba6](https://github.com/yannispgs/boardmate/commit/9b3cba650249c9270454e6c5f69f97baadc18eb9))
* **games:** catch the play screen up on a party counted elsewhere ([e916edf](https://github.com/yannispgs/boardmate/commit/e916edf43b113d6ebe67473deaf7008863a3c0af))
* **games:** drop the turn order where the game never hands a turn round ([0f1925a](https://github.com/yannispgs/boardmate/commit/0f1925aac4ddcceda334ac1efeae6eac99fba20d))
* **games:** finish the chained-game follow-ups ([c587aba](https://github.com/yannispgs/boardmate/commit/c587aba7d7cda33b05b2f358d7441cdcfd38f9bd))
* **games:** les retours restants de l'enchaînement de parties ([38c29bc](https://github.com/yannispgs/boardmate/commit/38c29bc9f0b85d426225996e8440fa37b4cfbee2))
* **games:** number each deal of an evening on the list ([2bddff5](https://github.com/yannispgs/boardmate/commit/2bddff58f22320fb1b294b4f64fbfc3570c302b8))
* **games:** read the evening whole, and name the turn only where it moves ([ae6ca8e](https://github.com/yannispgs/boardmate/commit/ae6ca8e2f87c271953aaa8488d697e08b560f404))
* **games:** record a party once, whoever counts the points first ([4565891](https://github.com/yannispgs/boardmate/commit/4565891c13730be3a190b64272e50b3ee8401de6))
* **games:** show a sitting's record on its folded row ([8050970](https://github.com/yannispgs/boardmate/commit/80509708abff353a255a9b6266d7b9ef192859c3))
* **games:** une partie ne peut être terminée qu'une fois ([74b552f](https://github.com/yannispgs/boardmate/commit/74b552fcd255e1b0e9cbfbff0a4987189d555377))
* **games:** warn that abandoning the last running deal seals the evening ([cdb254b](https://github.com/yannispgs/boardmate/commit/cdb254b2ff45f15941582907f73ec46d11202287))
* **jeux:** Papayoo — une partie par donne, sans chrono ([3a0acb6](https://github.com/yannispgs/boardmate/commit/3a0acb66afe9721d5a238f8af9d4fbc9b28eb3e0))
* mark personal bests and game records at the end of a party ([2f34e6b](https://github.com/yannispgs/boardmate/commit/2f34e6b861fc55f564b82b9a80ae4cf8a2d1e9ce))
* **phases:** correct the table stopwatch like the turn countdown ([e8741aa](https://github.com/yannispgs/boardmate/commit/e8741aad0e6b5997354fb2e95dd35ec5eed314a6))
* **phases:** describe a stage as phases, each with its own clock ([69dcc33](https://github.com/yannispgs/boardmate/commit/69dcc334bb52ca4104be212dc177b5bfd38ea82c))
* **phases:** jouer une génération phase par phase, chacune avec son chrono ([9e9afcc](https://github.com/yannispgs/boardmate/commit/9e9afcc54c4768ee12ecd9398a203065109a5bc7))
* **phases:** lire les temps par phase — récap, stats du jeu, stats du joueur ([95b4513](https://github.com/yannispgs/boardmate/commit/95b451389f84a92fd071d208f1a6793d126120cf))
* **phases:** name Terraforming Mars' phases in one word each ([1947ab2](https://github.com/yannispgs/boardmate/commit/1947ab269769d33479723b395146edb8f61fe3b5))
* **phases:** play a generation phase by phase, each on its own clock ([f46ac77](https://github.com/yannispgs/boardmate/commit/f46ac7779a1a6d95f43191d7b6ba544f1a6a2c9c))
* **phases:** rank each phase and join them with a chevron ([a627c2b](https://github.com/yannispgs/boardmate/commit/a627c2b2552a99c58775ef2b4df772ef9f371e7e))
* **phases:** read the phase clocks back — recap, game stats, player stats ([ca99d55](https://github.com/yannispgs/boardmate/commit/ca99d552f9b70f4341d250fc0648428d061d79df))
* **play:** black out the screen while the clock is paused ([1ae62c2](https://github.com/yannispgs/boardmate/commit/1ae62c2f261398d9356403796c423656ae31d043))
* **play:** correct the running turn's remaining time ([211c26b](https://github.com/yannispgs/boardmate/commit/211c26b2714b3072088f3559e4b7634526b64ce4))
* **play:** corriger le temps restant du tour en cours ([d442d8f](https://github.com/yannispgs/boardmate/commit/d442d8f041c43d9490fd9dcd5ca7635212632231))
* **play:** read the evening from the party on the table ([3752a26](https://github.com/yannispgs/boardmate/commit/3752a26bafb01a6bec69754a9e1a7169183c3034))
* **play:** tell the evening's remarkable facts between two deals ([ecef626](https://github.com/yannispgs/boardmate/commit/ecef626ff7a59e4137274f9ff47df86ce0fb182f))
* **pwa:** écran de chargement au lancement ([7ba970a](https://github.com/yannispgs/boardmate/commit/7ba970a76f5fd5410b8a5683f4d6e7e463b9b1b2))
* **pwa:** roll the die on the loading screen ([46885c2](https://github.com/yannispgs/boardmate/commit/46885c2ea164b131921ff65ea73f310f1cdec598))
* **pwa:** show a launch screen while the application comes up ([e07c739](https://github.com/yannispgs/boardmate/commit/e07c739cf5f4d399845ea2102e425ed25bd2d87a))
* **records:** announce the game record on the end screen and the list ([c1c9456](https://github.com/yannispgs/boardmate/commit/c1c945603565c5d37c26e767700cc6f58cc9bb95))
* **scores:** « PB » et « WR » au reveal et sur la feuille de fin ([92b337b](https://github.com/yannispgs/boardmate/commit/92b337be1cb8d4e7c974bdc04d8cb520104ceada))
* **scoring:** crown no record where luck deals it ([294a0f2](https://github.com/yannispgs/boardmate/commit/294a0f231844b44065dffd6c1d82b788ec097cf5))
* **scoring:** pas de record là où c'est la chance qui distribue ([5f1010f](https://github.com/yannispgs/boardmate/commit/5f1010f17bc92808d57dfed72cab5e2cef163bbb))
* **stats:** ask which game and which table the worst scores are read on ([6e81267](https://github.com/yannispgs/boardmate/commit/6e81267951a63f79d375f648647c01849979f837))
* **stats:** empty the games filter in one tap, and name the shorter side ([c4aec86](https://github.com/yannispgs/boardmate/commit/c4aec86525401171e6bd123156f9c15edc569c43))
* **stats:** encadrer, resserrer et rendre choisissables les sections de statistiques ([affa45d](https://github.com/yannispgs/boardmate/commit/affa45d076a8d3321aba2b79d688cc87b13037ab))
* **stats:** filter the player ranking by boardgame ([4d2bc53](https://github.com/yannispgs/boardmate/commit/4d2bc53249064570f7f6ef7761f048c146070ee7))
* **stats:** filtrer le classement des joueurs par jeu ([51eef1a](https://github.com/yannispgs/boardmate/commit/51eef1aefb211a934367292493bd3769db3a271f))
* **stats:** frame the sections that read one subject twice ([342e0ae](https://github.com/yannispgs/boardmate/commit/342e0ae958a31630ea8807129d0a333de90ddde8))
* **stats:** only call out a game a player clearly beats, or falls short of ([1d1f5e8](https://github.com/yannispgs/boardmate/commit/1d1f5e8a8769d1863068159a72c639765437be8f))
* **stats:** show an average stage breakdown in the games tab ([806a1dd](https://github.com/yannispgs/boardmate/commit/806a1ddc83e88140bbaef8b071e1ecfba1cbdd49))
* **stats:** vider le filtre des jeux d'un seul geste ([1096ea6](https://github.com/yannispgs/boardmate/commit/1096ea608a2c191af76c23b975001cf977366e71))
* support Papayoo, a trick-taking game counted manche by manche ([ff15ce4](https://github.com/yannispgs/boardmate/commit/ff15ce40a90b1234f7a7ffcbe170c0a3e6764d88))


### Bug Fixes

* **auth:** never create an account from the login form ([e19105c](https://github.com/yannispgs/boardmate/commit/e19105c41ce1ad343e6c1276b903513311db8251))
* **boardgames:** generic placeholders in the tie-break editor ([435f8dc](https://github.com/yannispgs/boardmate/commit/435f8dc4eedccaa699abad49881abf6f8390a65e))
* **boardgames:** move the tie-break order explanation into an info tip ([1c5222a](https://github.com/yannispgs/boardmate/commit/1c5222ae7c96806c36bdd7e642a34299f4d7afbf))
* **config:** drop the meaningless `| undefined` on the template default ([14b9b07](https://github.com/yannispgs/boardmate/commit/14b9b07da96757a0b69550bfa0852751ba6546ed))
* extract the zeroes line out of its nested ternaries ([aaae3bc](https://github.com/yannispgs/boardmate/commit/aaae3bca9c258abf16a86473f8e937818e174eb5))
* fit dropdown lists to the room the keyboard leaves ([e0218e4](https://github.com/yannispgs/boardmate/commit/e0218e4c00e705ef6f8e3482f6e4f7bab1d84749))
* **games:** offer hybrid games when recording a finished party ([6370f3b](https://github.com/yannispgs/boardmate/commit/6370f3b036401b19a5d0e837a2b1aa6eb00e4d5f))
* **games:** proposer les jeux hybrides pour une partie terminée ([53eb31b](https://github.com/yannispgs/boardmate/commit/53eb31b214560dc3283ce05bb12efea9c2ffcf73))
* give the game's record to the winner alone ([8636e62](https://github.com/yannispgs/boardmate/commit/8636e62b655c507bedd1599c406d5b97a3005133))
* menus déroulants coupés par le clavier sur téléphone ([798db35](https://github.com/yannispgs/boardmate/commit/798db35abfa9005fd60d9397ccd72d8112284a53))
* open the player list without raising the keyboard ([b9c5fa2](https://github.com/yannispgs/boardmate/commit/b9c5fa29ce21c4b41c9a5bc13c9d134426dfc792))
* **phases:** follow the shortened phase names into the statistics ([5e2dd1c](https://github.com/yannispgs/boardmate/commit/5e2dd1c07b01acbc8865561cb5ae97d6be524e46))
* **play:** garder l'écran allumé toute la partie, et le noircir en pause ([77e3d61](https://github.com/yannispgs/boardmate/commit/77e3d6193efdccf75f0074e70a80eeed275a8b4d))
* **play:** keep the screen awake for the whole game, pauses included ([e1f4ae5](https://github.com/yannispgs/boardmate/commit/e1f4ae50c5d1e22167f0b96e75ab030eacb1d350))
* **play:** record a finished party once, however many times it is pressed ([d5124a5](https://github.com/yannispgs/boardmate/commit/d5124a50e51b1eed41f77dafca1f92ff038faf74))
* **pwa:** keep the spinner and its label from touching ([89d9eb2](https://github.com/yannispgs/boardmate/commit/89d9eb22a399317f32586490d7164c97f4b4e9d8))
* **scoring:** put back the tie-break rules the game editor ate ([d43fa01](https://github.com/yannispgs/boardmate/commit/d43fa0198209f2cf0cd3d1cc2f7ea529ad067461))
* **scoring:** restaurer les départages perdus (Wingspan en prod) ([49ee524](https://github.com/yannispgs/boardmate/commit/49ee52464ac9c48b794d7f8c1a4ebe911b4a93d0))
* **stats:** bank the turn-played phase, and make both time charts readable ([8e13c88](https://github.com/yannispgs/boardmate/commit/8e13c880124e9e3c41eef21020a57468aa689466))
* **stats:** seed the best/worst folds and unpick the badge's JSX spacing ([5675216](https://github.com/yannispgs/boardmate/commit/567521625dbf9c8541395ebe09102ccca61ea6de))
* **ui:** keep the info bubble inside the screen ([2e1d896](https://github.com/yannispgs/boardmate/commit/2e1d896246bff083b489fd876758c4c78e200420))
* **ui:** let the info tip swallow its own click ([85e1de1](https://github.com/yannispgs/boardmate/commit/85e1de11b88147a92fb482e5731f50ad896b2fb4))
* **ui:** restore the spaces JSX drops around entity text ([ea0eb82](https://github.com/yannispgs/boardmate/commit/ea0eb82f950f39cf678811a3c69fa8a30428e0bc))

## [1.3.0](https://github.com/yannispgs/boardmate/compare/v1.2.0...v1.3.0) (2026-08-14)


### Features

* **boardgames:** add Splendor, whose target waits for the lap to end ([e38fcb1](https://github.com/yannispgs/boardmate/commit/e38fcb128e902b49692c0c73103cc1db176bc156))
* **boardgames:** Splendor, avec un objectif qui laisse finir le tour de table ([1c99ab5](https://github.com/yannispgs/boardmate/commit/1c99ab5bfd5087ca1e3c7c89ab8692f4ff1e26ff))
* **play:** show the closing lap on the turn order and owe the last seat his turn ([3c29373](https://github.com/yannispgs/boardmate/commit/3c29373e20569dab9b9fb66854d10b111f56367a))
* **rbac:** ask a permission instead of asking who is logged in ([2dfee37](https://github.com/yannispgs/boardmate/commit/2dfee376939cb8b761206cc0cc358298670e8f3d))
* **rbac:** compose a role, and read the change back before saving it ([9b0402a](https://github.com/yannispgs/boardmate/commit/9b0402a2ee61880f4ffc35b2c09ed28adf88bf4a))
* **rbac:** des permissions par rôle, décidées dans la base ([5de011a](https://github.com/yannispgs/boardmate/commit/5de011a9c593173eaa61be2b3441d0cff1502423))
* **rbac:** give a role a sentence, and fold its keys away ([51d7a92](https://github.com/yannispgs/boardmate/commit/51d7a92aa8b1a9eb8f884388a20d12ac8bb16de2))
* **rbac:** part disabling from editing, and let games.create finish the job ([82dff81](https://github.com/yannispgs/boardmate/commit/82dff81aa5db943965f5205628770fc8793099c4))
* **rbac:** part disabling from re-enabling on every deactivatable resource ([17ad958](https://github.com/yannispgs/boardmate/commit/17ad9585d6b383c95c7f788b41494b0601b68e0f))
* **rbac:** seed only the administrator role and open the grid to read ([5f369c8](https://github.com/yannispgs/boardmate/commit/5f369c8262a69e361d79cacfefff245ab1501467))
* **rbac:** split the keys CRUD was too coarse for, and thin the grid ([f8b3ca7](https://github.com/yannispgs/boardmate/commit/f8b3ca7186864ed722e8a93774ccaba03c95eec7))


### Bug Fixes

* **boardgames:** take Splendor's duration and player range from the table ([e2e64f3](https://github.com/yannispgs/boardmate/commit/e2e64f33f5394329a2e25a16e6e61453091911b0))
* **play:** keep the countdown audible after the screen has been asleep ([f7a588e](https://github.com/yannispgs/boardmate/commit/f7a588e75213a05a5a983ae707613845bcd78136))
* **play:** keep the countdown audible after the screen has been asleep ([87fcf3b](https://github.com/yannispgs/boardmate/commit/87fcf3b37e6d0104ed82b9cebb7bf164eec4fbe5))
* **rbac:** clear the five issues SonarCloud raised on the role editor ([aa8b75d](https://github.com/yannispgs/boardmate/commit/aa8b75d57b543587635427306375b9a9ea07b939))
* **rbac:** factor the recap's two diff blocks into one ([16edd1b](https://github.com/yannispgs/boardmate/commit/16edd1bfe9a2bdc9a1afb649ace65037849ee3be))

## [1.2.0](https://github.com/yannispgs/boardmate/compare/v1.1.0...v1.2.0) (2026-08-13)


### Features

* attribution des jalons de Terraforming Mars en partie ([1daf754](https://github.com/yannispgs/boardmate/commit/1daf754a48b5b18e021a70b67918d3b2a2ea44d3))
* count each game in its own unit in the games list ([6262ced](https://github.com/yannispgs/boardmate/commit/6262ceddf7d4665119b6ce25f601ffc8c371a60a))
* count each game in its own unit in the games list ([af72aa9](https://github.com/yannispgs/boardmate/commit/af72aa99391425b44840b22edcb2f2a28b576a3a))
* **finished:** détail des objectifs de manche et extensions sur une partie déjà jouée ([06a9af6](https://github.com/yannispgs/boardmate/commit/06a9af642e48f4fb0fbf66df4312a8633969a95a))
* **finished:** record a finished game's manche goals and extensions ([0dd6947](https://github.com/yannispgs/boardmate/commit/0dd6947691fdae58187b3083a6030e42293ab8d4))
* **finished:** score a « pas d'objectif » manche at zero, uneditable ([8fe6494](https://github.com/yannispgs/boardmate/commit/8fe6494a2a41e2f8d7bae38571d10463a07a1ee4))
* **games:** name the goal step « Choix des objectifs » ([f620e64](https://github.com/yannispgs/boardmate/commit/f620e648a429c9ae693de3965b7d50a89e93e754))
* hand out Terraforming Mars milestones during the game ([4efafaa](https://github.com/yannispgs/boardmate/commit/4efafaa0562316968263efa81e695af4a9f2e0f6))
* lay two goals of one family, on different targets ([3810c17](https://github.com/yannispgs/boardmate/commit/3810c17505d986751e5e9a98f6433260ee0de276))
* **milestones:** draw each milestone and pick its holder from a list ([27507e7](https://github.com/yannispgs/boardmate/commit/27507e75b221b0fd15776c64af93a13a42adb087))
* **milestones:** give each milestone drawing a size and a colour of its own ([676e988](https://github.com/yannispgs/boardmate/commit/676e988a072b0d8afe20c5078ef9e7bf2dfa0537))
* Odin, une partie comptée manche par manche ([739ee5d](https://github.com/yannispgs/boardmate/commit/739ee5d9147b2e0720299136f4bb6c381c85415f))
* play Odin, counted manche by manche until someone hits the bar ([de6a4bc](https://github.com/yannispgs/boardmate/commit/de6a4bce8db187b66cd6398e8ee362c20a90ca61))
* play Wingspan on a calendar of manches, with Océanie ([1209e5a](https://github.com/yannispgs/boardmate/commit/1209e5a712cbac74d6e4e0b8786b533f5037f9c9))
* **play:** close a « pas d'objectif » manche without asking for points ([6e9be43](https://github.com/yannispgs/boardmate/commit/6e9be43ccfba3b011599103e48148ddf6db0dd6b))
* **play:** close the turn ribbon on the manche being played ([183c693](https://github.com/yannispgs/boardmate/commit/183c693460106d0f43c5301a9ab342a8b2e28282))
* **play:** correct the seating of a game already under way ([b6e46ac](https://github.com/yannispgs/boardmate/commit/b6e46ac46fe7b0a53682f8694d9f49329b87a549))
* **play:** corriger l'ordre des joueurs d'une partie en cours ([0245a01](https://github.com/yannispgs/boardmate/commit/0245a01007c64a16f2a800eaed795bcb54f29505))
* **play:** nudge a manche's points rather than type them ([a62cefa](https://github.com/yannispgs/boardmate/commit/a62cefa95d5b1fddb2e54f8b1a4bd5d14ff2c92f))
* **play:** reopen a past manche, and cap what one can cost ([1d3074d](https://github.com/yannispgs/boardmate/commit/1d3074de0dfc286b6791eeaf26fe70bb7e1ca33e))
* **stats:** read Odin's parties in manches, not in time ([86d4909](https://github.com/yannispgs/boardmate/commit/86d4909de6bd0b19c190eb42e1f11232ab275dbf))
* Wingspan sur un calendrier de manches, avec l'extension Océanie ([99d7e86](https://github.com/yannispgs/boardmate/commit/99d7e862581396afd66243fd1a10f1935d2769d8))


### Bug Fixes

* **e2e:** look Terraforming Mars up by name instead of a copied id ([95dee46](https://github.com/yannispgs/boardmate/commit/95dee4691ecd8373edef67ec3b8226fa561ed8a3))
* hold the bowl's egg open on a light background ([63f1288](https://github.com/yannispgs/boardmate/commit/63f12887f3f5c9193713a21d5a729b480508fbf5))
* redraw the nest symbols after the owner's reading of the tokens ([6005f82](https://github.com/yannispgs/boardmate/commit/6005f82858d21d93b3046b5a029740f02ca3cc92))
* redraw the nest symbols upright, after the tokens ([39edefc](https://github.com/yannispgs/boardmate/commit/39edefcd1cd0d6d89f86cdf01fcc4413f018d937))
* sort goal parameter keys with an explicit comparator ([b792711](https://github.com/yannispgs/boardmate/commit/b792711c5035ced00eb857747726ed015f933059))
* **stats:** drop the per-player time figures a game never measured ([2b07466](https://github.com/yannispgs/boardmate/commit/2b07466f78943c81a7010e22beb49e7b3f111330))
* tune the nest symbols after the owner's reading ([0d1aeb7](https://github.com/yannispgs/boardmate/commit/0d1aeb71103ad189a0407d9574e04e21a74b3134))
* turn the nest symbols upright and swap bowl and cavity ([bbb6b87](https://github.com/yannispgs/boardmate/commit/bbb6b87d95982ed372b0f745205dd726ccb1bc0f))

## [1.1.0](https://github.com/yannispgs/boardmate/compare/v1.0.0...v1.1.0) (2026-08-11)


### Features

* "Structure du plateau" recap — dice combinations per resource ([27e8fcb](https://github.com/yannispgs/boardmate/commit/27e8fcba7f5372268e2d2b30b8ca4bea1a60d9c4))
* add 5-6 player board + resource-concentration & intersection-cap rules ([866ebc6](https://github.com/yannispgs/boardmate/commit/866ebc6111dba9cf47e96d9b42262b942639cfcf))
* add a FAQ per game, per extension and for Boardmate ([204e048](https://github.com/yannispgs/boardmate/commit/204e04805f2767789d410c0265e1b392a197d066))
* add Terraforming Mars ([5c115be](https://github.com/yannispgs/boardmate/commit/5c115be0f58f81caa67d3146a1d4944b4ec85460))
* add Terraforming Mars ([0968b42](https://github.com/yannispgs/boardmate/commit/0968b429bab87701e108ae7348b9805c26dc6faa))
* ajouter une partie déjà terminée (compte dans les stats) ([afb7ada](https://github.com/yannispgs/boardmate/commit/afb7adafd7111b14a989eff6bfb88fbab664f113))
* balance a scenario's resources zone by zone ([8da673a](https://github.com/yannispgs/boardmate/commit/8da673a479c2cee67f9b466efad4b4795794475f))
* balance by a % tolerance around each resource's fair share ([2d5c77b](https://github.com/yannispgs/boardmate/commit/2d5c77b56fadac4bf0e2f05cd6c7f9b93040bd9d))
* balanced random Catan board generator ([208230b](https://github.com/yannispgs/boardmate/commit/208230b41bc522b1da126af66cc4a26cf5d3a4cf))
* board generator — generic "Générer un plateau" section (Catan) ([c54f66a](https://github.com/yannispgs/boardmate/commit/c54f66ae9786a6dccfac08bbe9403288b0ed6c49))
* **boardgames:** browse a game's extensions from the Jeux list ([13d0d82](https://github.com/yannispgs/boardmate/commit/13d0d82ec54e76cc7803aba38e0c991022c6a564))
* **boardgames:** consulter les extensions d'un jeu depuis le menu Jeux ([3f860e8](https://github.com/yannispgs/boardmate/commit/3f860e8f1714795dfc13afb27d669b0706c771bf))
* **boardgames:** masquer le suivi selon l'ordre de jeu quand il n'a pas de sens ([10bf1a3](https://github.com/yannispgs/boardmate/commit/10bf1a3cce77a0eb9c2a960d3ede079ac9091dcb))
* **boardgames:** masquer le suivi selon l'ordre de jeu quand il n'a pas de sens ([3d4849a](https://github.com/yannispgs/boardmate/commit/3d4849add4aa41ddbd7e11198782a896edfa781b))
* **boardgames:** réordonner les champs de la feuille de score ([65e38c5](https://github.com/yannispgs/boardmate/commit/65e38c55aec9d3902335c14307aa5daa9d1048af))
* **boardgames:** réordonner les champs de la feuille de score ([7087a86](https://github.com/yannispgs/boardmate/commit/7087a8610d1213ca98fa4f507f4079249ff68aa7))
* catalogue des objectifs de fin de manche de Wingspan ([4c3f4ea](https://github.com/yannispgs/boardmate/commit/4c3f4ea18c55c7bb980dba641eb0f913ddde005b))
* catalogue Wingspan's end-of-stage goals ([3f0f504](https://github.com/yannispgs/boardmate/commit/3f0f50461a072a2f5a616a474a5312620e926e8a))
* Catan - Marins board generator (Le Nouveau Monde) ([4df443e](https://github.com/yannispgs/boardmate/commit/4df443ea2163a057f753dd69e54fb7ddf4d509fc))
* **catan-marins:** spread scenario harbours and keep 2:1 off its resource ([0c53070](https://github.com/yannispgs/boardmate/commit/0c530708db2ad83168f5255a05661c3d726fe702))
* **catan:** a fixed tile of a rolled terrain must carry a token ([e49d282](https://github.com/yannispgs/boardmate/commit/e49d2824cbcdd0f5669336a70e2c8d74de45d8d6))
* **catan:** ask a zone for the islands you want at draw time ([5651023](https://github.com/yannispgs/boardmate/commit/5651023aa22a0f5b33dabfabba99895297f040ac))
* **catan:** author a Marins scenario from the generator ([55ba25c](https://github.com/yannispgs/boardmate/commit/55ba25c786bb9c484c20c687371fc677e1991adc))
* **catan:** browse the Marins scenarios by their maps ([c5e7ff7](https://github.com/yannispgs/boardmate/commit/c5e7ff7e2082da316c2a483280aae7045f773382))
* **catan:** créer et modifier un scénario Catan - Marins ([557ded2](https://github.com/yannispgs/boardmate/commit/557ded22a6d10dabf4e2e0ad1711a9cbd423deed))
* **catan:** draw the gold river as a band on grey rock ([7ae63be](https://github.com/yannispgs/boardmate/commit/7ae63be48a3af71ee13526de570e81bb5da189fa))
* **catan:** edit an authored scenario as pure data ([fb01e00](https://github.com/yannispgs/boardmate/commit/fb01e00cddc3a16e815fa80514c28543d8bd1d5a))
* **catan:** fix the Marins map outline and steer it by its width ([6a71560](https://github.com/yannispgs/boardmate/commit/6a715604a623aaf47851e7c47d5f7d5a253a2f59))
* **catan:** keep red numbers off gold rivers ([4d3558c](https://github.com/yannispgs/boardmate/commit/4d3558c51bdc8cb3dd6ae0d8b788314bb1e1b353))
* **catan:** keep the reds off a visible gold river ([f586e55](https://github.com/yannispgs/boardmate/commit/f586e55b92d55d2fed2a4896ec031b6eb4ca6c19))
* **catan:** leave a free corner between two harbours ([e71650f](https://github.com/yannispgs/boardmate/commit/e71650fc7372b669b43c63287af047d73ab56032))
* **catan:** lift stranded harbours off a repainted map ([79c4c0c](https://github.com/yannispgs/boardmate/commit/79c4c0c3d1788dbf6cb96d10a05bfe98c5c2d57c))
* **catan:** list scenarios by what tells them apart, and filter on seats ([6ec951e](https://github.com/yannispgs/boardmate/commit/6ec951ea37c9491c740826704f274768a47824d3))
* **catan:** list the fog's tiles and tokens, and hide its water ([d7b4fbc](https://github.com/yannispgs/boardmate/commit/d7b4fbc43751c7df17457ddfebb081916d95e3f8))
* **catan:** offer the fog preparation list in the scenario editor ([a003895](https://github.com/yannispgs/boardmate/commit/a003895b19dee075c75088afb6e38eda015338db))
* **catan:** only offer the edges a harbour can actually be pinned on ([c6c646f](https://github.com/yannispgs/boardmate/commit/c6c646f03c5bb2eb6f61a0aa8dbfc296670ecab3))
* **catan:** pick a fixed tile's token from the two rows it is printed in ([2d9a31f](https://github.com/yannispgs/boardmate/commit/2d9a31f60727af03be176534f6b659f38fa953c5))
* **catan:** reach the scenario editor from where scenarios are listed ([2574efe](https://github.com/yannispgs/boardmate/commit/2574efed7a751dd13d22380620627a65b12d2e54))
* **catan:** scénarios Marins décrits en données (zones, ports, brume) ([44e4b00](https://github.com/yannispgs/boardmate/commit/44e4b00364b7d4ce416cb41db868160f5e3f385c))
* **catan:** scénarios Marins décrits en données (zones, ports, brume) ([b4645d0](https://github.com/yannispgs/boardmate/commit/b4645d0027c59bd36734ece045130568b4777e38))
* **catan:** tighten the bags and move the eraser onto the map ([5d1424d](https://github.com/yannispgs/boardmate/commit/5d1424dd0e60f61d6059ef04968d4d9898362f5b))
* colour the whole 2:1 port marker by its resource ([2a1cb95](https://github.com/yannispgs/boardmate/commit/2a1cb95a6a65463a0aa56015bd4064891e676296))
* composable game extensions + Catan Marins tracking ([b3c4c67](https://github.com/yannispgs/boardmate/commit/b3c4c673ebb306bf29ea95c7b80390996e5ff772))
* default balance tolerance to ±20% (was ±25%) ([cf6dd8c](https://github.com/yannispgs/boardmate/commit/cf6dd8c61376ca9dc240460876cdb77f02ab9ff1))
* départager les ex æquo, sinon victoire partagée ([dc0b9ae](https://github.com/yannispgs/boardmate/commit/dc0b9aea419ca29000e6399c87f671f7758dafa0))
* dot-plot view + toggle for the score distribution ([960ead8](https://github.com/yannispgs/boardmate/commit/960ead816be69de2a088e2166d0ff163bf9b1458))
* draw the generator's boards from the authored scenarios ([908661e](https://github.com/yannispgs/boardmate/commit/908661eb8ec369a035069b6e34471b87ebc59247))
* **end-game:** move "add point detail" into the score slide-over ([73a6d8f](https://github.com/yannispgs/boardmate/commit/73a6d8faa25ab98ef380f59ce9ba229251fd5cd5))
* **end-game:** view the final score in a right slide-over ([56acd8b](https://github.com/yannispgs/boardmate/commit/56acd8b616f75c5337fc02094526a1618999243c))
* **end-game:** view the final score in a right slide-over ([efaa919](https://github.com/yannispgs/boardmate/commit/efaa919369d1bff0b76962096dd5d4cde09e4b78))
* extensions composables + suivi de Catan Marins ([07023f4](https://github.com/yannispgs/boardmate/commit/07023f4d5a579d5bc5dfac5f668cf179be7e3a1b))
* **extensions:** store authored scenario boards in the database ([ce4639f](https://github.com/yannispgs/boardmate/commit/ce4639f32b6c89fefdf8fabde408fcfee8fcf9bf))
* FAQ par jeu, par extension et pour Boardmate ([a4accd2](https://github.com/yannispgs/boardmate/commit/a4accd2b24d0be1ea5286dd602ceaa694bd626ee))
* **faq:** add a question from the in-game FAQ panel ([9999357](https://github.com/yannispgs/boardmate/commit/99993574b276ee75d82f943a8133131d5261d535))
* **faq:** ajouter une question depuis la FAQ en partie ([1be4c5e](https://github.com/yannispgs/boardmate/commit/1be4c5ef3c471684832fa2ba3f92ffe183ee1d71))
* **faq:** float the in-game add button in the bottom corner ([2fc180b](https://github.com/yannispgs/boardmate/commit/2fc180b206dc4bcea6f51607ba9c79e3959878ba))
* **faq:** move the in-game FAQ button to the top-right corner ([d4dc96a](https://github.com/yannispgs/boardmate/commit/d4dc96a80194c0c8c8249f8ff35c37aadbf1b882))
* fix the ends of a scenario's middle row to the open sea ([d9a7e8b](https://github.com/yannispgs/boardmate/commit/d9a7e8be9e11fc2d796a64b969447dc44f74e330))
* fixed header + heading and pinned action on list screens (scroll only the list) ([82138ec](https://github.com/yannispgs/boardmate/commit/82138ece61c0dd482712dd305392849bb0660de5))
* **games:** draw the board before the game starts ([d4ccc62](https://github.com/yannispgs/boardmate/commit/d4ccc62ffc7562b0ee5b2a0a0dd784484f1f3899))
* **games:** épingler le score à atteindre au récap de lancement ([6d6db29](https://github.com/yannispgs/boardmate/commit/6d6db2942b9b73745a368ec72fc387ad384e8d44))
* **games:** fill a category game's breakdown after the fact ([1f9d836](https://github.com/yannispgs/boardmate/commit/1f9d83686197c081bc2513b0d77cd97799dceb89))
* **games:** filter the games list and search the players list ([8aa529f](https://github.com/yannispgs/boardmate/commit/8aa529fa8c9f30be3b2b62ef9202f83b4f49cc64))
* **games:** filter the games list by status ([3ad2aa1](https://github.com/yannispgs/boardmate/commit/3ad2aa1e504dae12bc494f007e8f14c197b13d5c))
* **games:** filtrer les parties, chercher un joueur ([bb38d17](https://github.com/yannispgs/boardmate/commit/bb38d17ca47a30e93b4bece74ffb8938461e8058))
* **games:** flip through the scenario boards before launching ([ae31477](https://github.com/yannispgs/boardmate/commit/ae314778669b8150df1cc0c1813cc94ee0910e76))
* **games:** garder « Continuer » en vue et les joueurs choisis en tête ([bd23d02](https://github.com/yannispgs/boardmate/commit/bd23d027d37b519a8b56e189393a638850c148a9))
* **games:** inline category entry + total/detail toggle for finished games ([e46ff54](https://github.com/yannispgs/boardmate/commit/e46ff540b23284135175c79c448d644852a7cd40))
* **games:** only ask for the winner of a finished game on a tie ([00abbba](https://github.com/yannispgs/boardmate/commit/00abbba570aa2ff2029ebab2e3ac28a91a4ce523))
* **games:** put "Ajouter une partie terminée" next to "Nouvelle partie" ([07483f1](https://github.com/yannispgs/boardmate/commit/07483f1d421d6ef3c75c5d5f573418ba290ec564))
* **games:** show + validate the total when filling a game's breakdown ([75eb524](https://github.com/yannispgs/boardmate/commit/75eb524729a1652d4e71f3e9c6be2bc554aa3cfd))
* generator settings — force the desert to the centre (default on) ([79361a7](https://github.com/yannispgs/boardmate/commit/79361a7a68c7625ae0e8353c45638c8e3bf04362))
* horizontal/vertical toggle for 5-6 board, unmet-rule warnings, 75 candidates ([c5c0651](https://github.com/yannispgs/boardmate/commit/c5c06511741bd4a0c057183e0563198c36a447fa))
* leave a game's extensions the way you came in ([d8b7d82](https://github.com/yannispgs/boardmate/commit/d8b7d826025f0aa53c365738d986294791f9beb9))
* let one tile carry two harbours a corner apart ([e264f4c](https://github.com/yannispgs/boardmate/commit/e264f4c684f5556c8f04b7fdd62f50eb4f07e461))
* make each placement constraint configurable in the generator ([c8d0990](https://github.com/yannispgs/boardmate/commit/c8d09900a89df6050fb476122e60d912dd1570d1))
* make the placement-rules recap reflect the current settings ([bef4f37](https://github.com/yannispgs/boardmate/commit/bef4f379ddbbd29b2fd642ee63d9d2e9753a0707))
* manage the Marins scenarios on the game they extend ([d7388bb](https://github.com/yannispgs/boardmate/commit/d7388bb36fac0e7cbb4119555e0e8b9c5e01a397))
* **marins:** let a scenario hold no random zone at all ([ec97b2b](https://github.com/yannispgs/boardmate/commit/ec97b2bc90722477bc247c09a6d5835ba94ae9de))
* open the wheel's player list on focus (all players, alphabetical) ([0ae874f](https://github.com/yannispgs/boardmate/commit/0ae874f516e496c6d7afc10cb281f05829250f40))
* penalise 4+ adjacent same-resource pairs; port rule = adjacency ([7f92246](https://github.com/yannispgs/boardmate/commit/7f9224660e363f3525ecb5c128f8cd2af0754f27))
* penalise resource clustering when generating the board ([e135d6f](https://github.com/yannispgs/boardmate/commit/e135d6f5f88171105c71004de39c893edc61e310))
* pin the "Nouveau X" action to the bottom of list screens ([07e37ac](https://github.com/yannispgs/boardmate/commit/07e37ac79613dc8633b40e2ca655553e778f27cb))
* **play:** hold a tie for the win until the reveal reaches it ([14029da](https://github.com/yannispgs/boardmate/commit/14029dabae5493fe9ec1b20f4a0a645fca4f15f3))
* **play:** lay the turn ribbon out as a sequence and hold to pass ([4165b0b](https://github.com/yannispgs/boardmate/commit/4165b0bc8a52055e8739d4751b6ed7a1e98acd00))
* **play:** play Terraforming Mars in generations, with a Passe button ([54f16ec](https://github.com/yannispgs/boardmate/commit/54f16ece1aeaeb3431b4096eed6341eeae7d7903))
* **play:** play Terraforming Mars in generations, with a Passe button ([f798090](https://github.com/yannispgs/boardmate/commit/f798090396367352842a65cc0d7393b2e50bfcf9))
* **play:** sit the pass button beside the next-turn one ([f08a304](https://github.com/yannispgs/boardmate/commit/f08a3043863fa60b10a5c614f68d1a90dd4e31cb))
* points par tour joué quand la partie s'arrête en plein tour de table ([49c8d75](https://github.com/yannispgs/boardmate/commit/49c8d75d0b8f2f7de35a3df6b1b49a6d8c7fc55e))
* read the FAQ during a game, from a right-edge tab ([0da2c28](https://github.com/yannispgs/boardmate/commit/0da2c282fcbfc30d300cb558176569114902a6bf))
* read the FAQ during a game, from a right-edge tab ([eda46e7](https://github.com/yannispgs/boardmate/commit/eda46e7ff6c07d40fe207f83357cb571ec7557b0))
* read the score per turn played when a game ends mid-lap ([400ffc4](https://github.com/yannispgs/boardmate/commit/400ffc408be584b76ccdd930ddda76bc5f626c56))
* record an already-finished game so it counts in the stats ([532bf68](https://github.com/yannispgs/boardmate/commit/532bf6873675cd016a1771922272bc69d12d2ddd))
* roue de la chance autonome depuis l'accueil ([924d046](https://github.com/yannispgs/boardmate/commit/924d046d5474b412b87215b4837dcd8e1203eb20))
* say which extension and scenario a game was played with ([2393350](https://github.com/yannispgs/boardmate/commit/23933509813d282ae73b48022da85b6fbdcc6445))
* **scenarios:** drop the token field on a sea or desert tile ([c2c208a](https://github.com/yannispgs/boardmate/commit/c2c208a399275ac4e8a88ca8313eb9ef4d1810aa))
* **scenarios:** export and import a scenario as text ([72a08a0](https://github.com/yannispgs/boardmate/commit/72a08a0614fbba3ea4506693657d67948417111e))
* **scenarios:** export et import d'un scénario en texte ([9a3dbfa](https://github.com/yannispgs/boardmate/commit/9a3dbfa0192048dcb34e71512ba13be8fef2a6b0))
* **scenarios:** forbid harbours on a zone drawn face down ([45cfc47](https://github.com/yannispgs/boardmate/commit/45cfc47e83bbe7d53edfc78e34bd8dcb54f521b8))
* **scenarios:** hide the zone panels on the fixed-tile tool ([c4a43aa](https://github.com/yannispgs/boardmate/commit/c4a43aa7aef6f5d140c798189f81b64b2d652b0a))
* **scenarios:** let the scenarios screen scroll as one document ([c561f1c](https://github.com/yannispgs/boardmate/commit/c561f1c9e0f5642fc159c23894710e74cd534632))
* **scenarios:** one harbour per tile, pinned on certain land only ([00452eb](https://github.com/yannispgs/boardmate/commit/00452eb110378b4bca63e4456d7c70f45d9263e8))
* **scenarios:** pick a fixed tile's token from the legal values ([0973fbe](https://github.com/yannispgs/boardmate/commit/0973fbe4f3e5c95c2bd950c676a37f2e3e4abacf))
* **scenarios:** pin harbours outside every zone ([f8618dd](https://github.com/yannispgs/boardmate/commit/f8618dda86fa4192c541c428a1fbea6bb88e3dba))
* score distribution (histogram + dot plot toggle) in the game stats ([62badd3](https://github.com/yannispgs/boardmate/commit/62badd3ef7dc85847dd1349c5268b3528fd5824f))
* score distribution histogram in the game stats ([de02e8a](https://github.com/yannispgs/boardmate/commit/de02e8acd54238d86b208f24c9fe87417664fa28))
* **scoring:** des symboles à la place des textes sur la feuille de score ([8bc7e56](https://github.com/yannispgs/boardmate/commit/8bc7e5661ae170f28909d0eb52036e00156c430e))
* **scoring:** label a scored line with a symbol instead of words ([64bb03b](https://github.com/yannispgs/boardmate/commit/64bb03bd362e783245383c42de9342ef6db2bf38))
* **scoring:** options can raise the score to reach ([47b8391](https://github.com/yannispgs/boardmate/commit/47b8391773fe39ee4f4cea758f74ae6cfb8d587a))
* **scoring:** prévenir avant de supprimer une catégorie déjà notée ([3f38006](https://github.com/yannispgs/boardmate/commit/3f38006d76ab3535682e5474d4b9140b82a546f2))
* **scoring:** start/floor scores so games never end unscored ([4663039](https://github.com/yannispgs/boardmate/commit/4663039cec52bf40a7f1bcffb929fbaa8472e3af))
* **scoring:** start/floor scores so games never end unscored ([751b448](https://github.com/yannispgs/boardmate/commit/751b448ec858b993add6b9d683ad6727c963aa62))
* **scoring:** warn before dropping a scored category, keep history in the charts ([7282b0a](https://github.com/yannispgs/boardmate/commit/7282b0a5b626f96d9a1ae9288c77d8564a5608f7))
* scroll only the item list, keeping the header and heading fixed ([d0fe57f](https://github.com/yannispgs/boardmate/commit/d0fe57fe38ff5e5ec369d0c04403308b5ce1f30c))
* settle ties with the game's own rules, else share the victory ([32b1e7b](https://github.com/yannispgs/boardmate/commit/32b1e7be2b164321c9e7d0b02a213630276bae71))
* show the app version on the home page, drop the "v1" tile badges ([47b368a](https://github.com/yannispgs/boardmate/commit/47b368aeba475a07876a204264345a48bf0e3bf2))
* show the app version on the home page, drop the "v1" tile badges ([7cb99e8](https://github.com/yannispgs/boardmate/commit/7cb99e81f73ac7a073f009eb76ff19831a5dbdd8))
* **splito:** compter les points sur les tas partagés entre voisins ([ba3c405](https://github.com/yannispgs/boardmate/commit/ba3c405e7c1245509b213c35cae9678107da7101))
* **splito:** record a finished game on its shared piles ([65c3ac6](https://github.com/yannispgs/boardmate/commit/65c3ac6c0f4ff08b0e7b43379c83edfdbaa3260b))
* **splito:** score the game on the piles shared between neighbours ([5f83c38](https://github.com/yannispgs/boardmate/commit/5f83c38ed29251d4d3a517c44501e82da0630076))
* standalone wheel of fortune from the home menu ([b89334c](https://github.com/yannispgs/boardmate/commit/b89334cf3130eedfc67f8cda2b77eba6fa7a1ba9))
* statistiques selon l'ordre de jeu (Catan) ([f829452](https://github.com/yannispgs/boardmate/commit/f829452e58ef98f0e681355ea1e511d286f17c48))
* **stats:** Cascadia point-distribution charts ([97e45ba](https://github.com/yannispgs/boardmate/commit/97e45ba693b14054d9f5df56b0b31522c993c228))
* **stats:** fair seat position + reusable click InfoTip ([2457681](https://github.com/yannispgs/boardmate/commit/24576814d167d80b43858e20cb94c6c641536689))
* **stats:** filtre joueurs limité aux co-équipiers de la sélection ([4a3c4f1](https://github.com/yannispgs/boardmate/commit/4a3c4f1433699e78f63582ad83d54f6a0243d5c4))
* **stats:** give every standalone score line its own slice ([db0e796](https://github.com/yannispgs/boardmate/commit/db0e79672f987ead9749d0a92d56d4c7988c0394))
* **stats:** graphiques de répartition des points Cascadia ([4795eb9](https://github.com/yannispgs/boardmate/commit/4795eb97534381d1ef7786a6748c17a54666e66c))
* **stats:** mark the mean on the score histogram ([420697b](https://github.com/yannispgs/boardmate/commit/420697b02429167c5d0e7183b3c4f248e6116886))
* **stats:** narrow the player filter to co-players of the selection ([4c9ac47](https://github.com/yannispgs/boardmate/commit/4c9ac4783010d43d659e4f49348accd3b344cddc))
* **stats:** no upper limit on players compared in category charts ([14d2fce](https://github.com/yannispgs/boardmate/commit/14d2fce38c34a1d72bdcb60e1030ed1f7d9c02f3))
* **stats:** répartition des points adaptée aux catégories de chaque jeu ([2a47ec5](https://github.com/yannispgs/boardmate/commit/2a47ec55952b0c3d23031976f4b9ba5d2a51bba8))
* **stats:** répartition des points adaptée aux catégories de chaque jeu ([a8ded6c](https://github.com/yannispgs/boardmate/commit/a8ded6c265dd05517e9ceb2317c43003c1cc9106))
* **stats:** repère de la moyenne sur l'histogramme des scores ([bff6f08](https://github.com/yannispgs/boardmate/commit/bff6f08b569befd128e08e973c1e8a0cfdfe2df2))
* tell an official scenario apart from an authored one ([90a73f8](https://github.com/yannispgs/boardmate/commit/90a73f8ca263fe094253082e47cd483feaab6119))
* tell the reader when a board is balanced zone by zone ([edd0ab7](https://github.com/yannispgs/boardmate/commit/edd0ab74b3112bc223c7099b90cdc4227d785dc4))
* terrain no-mono-triangle rule, desert ring options, ignore-constraints ([d3e249e](https://github.com/yannispgs/boardmate/commit/d3e249e2820346425f894dac950a039cca6e698a))
* the wheel stops at a random angle; winner is whoever's under the pointer ([c1e4310](https://github.com/yannispgs/boardmate/commit/c1e4310e761e77e0bfcbc913ec1fb4cc342c4e16))
* toggle a player on/off the wheel by clicking its name; drop bulk-add ([3ee40d8](https://github.com/yannispgs/boardmate/commit/3ee40d8db364f0692072eca654cbf64026f8d435))
* tune the generator on a Marins scenario, from the scenario itself ([7fa74b7](https://github.com/yannispgs/boardmate/commit/7fa74b7ff9517b841535019f927df63a973163e7))
* turn the wheel entry input into a player search with a create option ([ff4b05d](https://github.com/yannispgs/boardmate/commit/ff4b05dbc56d3b462849960a985094aa137aa11b))
* turn-order stats (first / middle / last) for opted-in games ([7b39c90](https://github.com/yannispgs/boardmate/commit/7b39c901f215a7148e51bcc2b4293b496f516fe3))
* **ui:** explain normalised / ambiguous metrics with info bubbles ([9978d66](https://github.com/yannispgs/boardmate/commit/9978d6622851bb933c9cf385475231d2cc0b49d6))
* **ui:** info-bulles sur les valeurs normalisées / ambiguës ([9822ad7](https://github.com/yannispgs/boardmate/commit/9822ad7a16aed8d7b2dc860b622ffdae3120bf1b))


### Bug Fixes

* **boardgames:** keep an extension's scenarios to three visible rows ([e824255](https://github.com/yannispgs/boardmate/commit/e824255ca88531b7639df0c921925582e3d4ac4f))
* **boardgames:** mark the move buttons' props as read-only ([c938998](https://github.com/yannispgs/boardmate/commit/c9389984d8485294ca4cf01ffe69b50cbcf0fdd0))
* **boardgames:** wrap the detail-section label in a span ([5595ed2](https://github.com/yannispgs/boardmate/commit/5595ed2dac05f40370613a2ef08aea09d168a518))
* **catan-marins:** paint the scenario canvas by sliding a finger across it ([8709646](https://github.com/yannispgs/boardmate/commit/8709646e6c4eca37acdb4f7b7cf86f23e1ac59ed))
* **catan:** a tile whose bag holds no token costs the board nothing ([d639cfb](https://github.com/yannispgs/boardmate/commit/d639cfb948a75d6bc58d7b3f1497b0fd6cc72cde))
* **catan:** lay the token counters across, five to a row ([92a4959](https://github.com/yannispgs/boardmate/commit/92a4959e8aa658e3cd7f50e0c616f7d0bdb96ce7))
* **catan:** les emplacements de ports sont toujours définis par le scénario ([9025910](https://github.com/yannispgs/boardmate/commit/902591052153bae6e7146ef48cf95a7034b00758))
* **catan:** let the scenario name and target scroll away ([d10ee84](https://github.com/yannispgs/boardmate/commit/d10ee842ae2e5995163012d688c55f53df76b924))
* **catan:** mark the face-down marker's props read-only ([ef7ec85](https://github.com/yannispgs/boardmate/commit/ef7ec85c40fbcbff4aa64427f29e29a7fd2413ab))
* **catan:** say that unpinned harbours are drawn at random ([0bf764a](https://github.com/yannispgs/boardmate/commit/0bf764af0ebc53f5ccdf37dfac5edbb1102ef4cb))
* **catan:** show the scenario link as editing, not adding ([aa0b1a3](https://github.com/yannispgs/boardmate/commit/aa0b1a3b5a58ffeda91532bf7127f682c3eb7d3f))
* **catan:** sort a corner's spaces with an explicit comparator ([cc04fd5](https://github.com/yannispgs/boardmate/commit/cc04fd5e965bdc16088f9f0f98e435a0e44127d3))
* compute the live time monopoly on completed rounds only ([01f4eaf](https://github.com/yannispgs/boardmate/commit/01f4eaf1d4c4420241b58004cbfa25fdfa484c03))
* compute the live time monopoly on completed rounds only ([0edde2f](https://github.com/yannispgs/boardmate/commit/0edde2fb7bba28e766b0a714dcaa0e7ee0a5976b))
* don't re-validate an existing logo when editing a boardgame ([a225b62](https://github.com/yannispgs/boardmate/commit/a225b62b46c9c6eb65133faf3a9eaf972a079de7))
* don't re-validate an existing logo when editing a boardgame ([547b7f5](https://github.com/yannispgs/boardmate/commit/547b7f53ca34d1c12fb1708434c47ddd11614faa))
* **drawer:** silence a closed drawer so two can share a screen ([c8949ca](https://github.com/yannispgs/boardmate/commit/c8949cac9493b3a9c7f580055326360db3992942))
* **e2e:** follow the scenario screens where they moved ([4e8bc13](https://github.com/yannispgs/boardmate/commit/4e8bc13ab0a976d768bc9cb52643fbfc6c4d5789))
* **e2e:** let the defaults save land before reloading ([d876c9c](https://github.com/yannispgs/boardmate/commit/d876c9c2580cc16d070429bb6e20ce58b381f4ae))
* **e2e:** remettre la suite complète au vert ([e3dc91a](https://github.com/yannispgs/boardmate/commit/e3dc91acafbb6fe2d23635a732dac8abae70dc88))
* **end-game:** a single rank 1 in the final standings ([1556c5e](https://github.com/yannispgs/boardmate/commit/1556c5e21dc5187050b613d56331c1cd0bb5caec))
* **end-game:** make the drawer backdrop a native button ([c923459](https://github.com/yannispgs/boardmate/commit/c9234592137f36672fffaea47b5abf1c519bb6a6))
* **games:** file games under the local day, not the UTC one ([c393e0e](https://github.com/yannispgs/boardmate/commit/c393e0efa8ec9e0a8087cd5303886b5df51c5e1c))
* **games:** keep the buttons on a carousel slide clickable ([ea2b413](https://github.com/yannispgs/boardmate/commit/ea2b41356bd0806bcc181252e13c22bfb193c0d8))
* **games:** make the board carousel answer every swipe ([15c2107](https://github.com/yannispgs/boardmate/commit/15c21070a9bd39020ca6c7ea014782bb11160c62))
* **games:** ne plus rogner le contour des cartes qui défilent ([e0d148b](https://github.com/yannispgs/boardmate/commit/e0d148bcdd34360acb1c1a43df5b5b50281fb55a))
* **games:** open a tooltip downwards when the room above is too tight ([7ea1d3a](https://github.com/yannispgs/boardmate/commit/7ea1d3adf9c3b7e688eae655a54aeb52c37a20d9))
* **games:** show a tooltip only for the card being hovered ([5f8a2e2](https://github.com/yannispgs/boardmate/commit/5f8a2e2cc519f7a61fb2f66bc111db1b529b60be))
* honest bounds in the resource-balance warning ([ec24625](https://github.com/yannispgs/boardmate/commit/ec24625228c38df7f9106b3f3d65ef4c17c25729))
* **infotip:** restore the space after a bold label in three bubbles ([f589e57](https://github.com/yannispgs/boardmate/commit/f589e5767a034b18b517beb16f98a54832f548ef))
* let every scenario be edited and deleted ([d856ca9](https://github.com/yannispgs/boardmate/commit/d856ca91ec7c5ea03f6549c3e67e2ee5dfa75ae1))
* n'afficher que l'infobulle de la carte survolée ([c7b3576](https://github.com/yannispgs/boardmate/commit/c7b3576fd8289ba42f5a788cdca3493e81146161))
* **play:** wrap the pass button's label in its own element ([29ba853](https://github.com/yannispgs/boardmate/commit/29ba8539f094380c9e1fbbd0de547343d06be35b))
* record Cascadia's animal detail flag as a migration ([7f9903f](https://github.com/yannispgs/boardmate/commit/7f9903f0a49b7f79231e751abec48e868d61526f))
* record Cascadia's animal detail flag as a migration ([12b86ed](https://github.com/yannispgs/boardmate/commit/12b86edcacd52d6c9e9bd6a9d88498ed755bc12d))
* seed the board with Web Crypto instead of Math.random ([6ffbd53](https://github.com/yannispgs/boardmate/commit/6ffbd53563321739618e4aba4fc9388770ec2168))
* **stats:** average time/round figures over played games only ([504e5cc](https://github.com/yannispgs/boardmate/commit/504e5ccab57de10ad1966f378c2a214ab1587e5f))
* stop iOS Safari zooming in when a form field is focused ([79775fa](https://github.com/yannispgs/boardmate/commit/79775fa37251a9a9a7d1d0a93c192be891c32749))
* stop iOS Safari zooming in when editing a form field ([290a30e](https://github.com/yannispgs/boardmate/commit/290a30e540933cbc8a802e29d04287de517e7959))
* **ui:** keep a modal's footer clear of what its body unfolds ([c15b379](https://github.com/yannispgs/boardmate/commit/c15b379c55c436287b77e9b11e363a459b2d5e4d))
* **ui:** mark the icon props read-only ([80585ed](https://github.com/yannispgs/boardmate/commit/80585ed92d68d6e4472f01b6b1b6e1be8a6929f6))

## [1.0.0](https://github.com/yannispgs/boardmate/compare/v0.2.0...v1.0.0) (2026-07-12)


### Features

* add foundation (domain, config validation, repositories, supabase client, PWA) ([2df98e7](https://github.com/yannispgs/boardmate/commit/2df98e7ac5b7fa5b080d6082e3fd88c46130bbee))
* **auth:** app-level rate limit on login (escalating block, prod only) ([01136eb](https://github.com/yannispgs/boardmate/commit/01136ebf7c828e52b08f30ec649a321f45f2edb9))
* **auth:** bouton « Renvoyer le code » limité à 60 s ([30be771](https://github.com/yannispgs/boardmate/commit/30be77126cee337b8c75aa4eda67aad068d9a61c))
* **auth:** connexion par code à 6-8 chiffres (au lieu du lien magique) ([ea2e3c3](https://github.com/yannispgs/boardmate/commit/ea2e3c3feb40a84222cd306e1c649038959bd3d3))
* **auth:** connexion par magic-link (Supabase OTP) ([907d582](https://github.com/yannispgs/boardmate/commit/907d5822fa5721b97da46074db05c604308c5660))
* **auth:** email OTP code login (two-step) instead of magic link ([0fc41f2](https://github.com/yannispgs/boardmate/commit/0fc41f288be0355bb2bfb1d1324823343b3a51f1))
* **auth:** magic-link sign-in with session proxy ([151bf85](https://github.com/yannispgs/boardmate/commit/151bf85244419fc54dbee57eed54a0519c2b5d37))
* **auth:** partager la session entre les previews de PR ([88e50b0](https://github.com/yannispgs/boardmate/commit/88e50b0a2d09801052d190476e3d6d02c477b48e))
* **auth:** rate limit sur la connexion (blocage exponentiel, prod only) ([ad5d1d5](https://github.com/yannispgs/boardmate/commit/ad5d1d50a20e90add3a4a0abb6505766858202d7))
* **auth:** rate-limit the "resend code" button to 60s ([b25ef35](https://github.com/yannispgs/boardmate/commit/b25ef35dc0ed99fe60761d58b3320b581cbf2433))
* **auth:** share the session across preview subdomains ([96cbab5](https://github.com/yannispgs/boardmate/commit/96cbab57318c6850cc0b0f2468694b1bd6ee3894))
* **boardgames:** adapter Supabase + écran CRUD de la ludothèque ([94a5290](https://github.com/yannispgs/boardmate/commit/94a529092dd3b011f49e6d03e669653a638fd0ee))
* **boardgames:** adapter Supabase + écran CRUD de la ludothèque ([bdfe8cb](https://github.com/yannispgs/boardmate/commit/bdfe8cb16975b02c1d892fd3a799be5bc4152c38))
* **boardgames:** add "paste image" as a third logo source ([eab6f8a](https://github.com/yannispgs/boardmate/commit/eab6f8aa530d2026a8463682df5cfa4c7fbb26dc))
* **boardgames:** collapse the category scoresheet + use the config icon ([f8134b7](https://github.com/yannispgs/boardmate/commit/f8134b78a9c7787595f6bcb658429e76af8a14f7))
* **boardgames:** coller une image comme 3ᵉ source de logo ([d2dcd65](https://github.com/yannispgs/boardmate/commit/d2dcd652f0173e4be1f605660a731998e971ab85))
* **boardgames:** deactivate, delete-guard, and hide deactivated games ([31fbfb0](https://github.com/yannispgs/boardmate/commit/31fbfb0fd7f1b377b1772c73d02ba82a07232efc))
* **boardgames:** declare the turn mode from the game settings form ([d6a48ba](https://github.com/yannispgs/boardmate/commit/d6a48ba6038a4525b38d716d5e6566d0b9444b83))
* **boardgames:** edit a game's category scoresheet from the form ([efa3fcb](https://github.com/yannispgs/boardmate/commit/efa3fcb2522f4623ab3937000109e2f9f40d7677))
* **boardgames:** edit a game's scoring type from the edit form ([df9fd2f](https://github.com/yannispgs/boardmate/commit/df9fd2f6d3618e4ede246628f68bf63a99e0006c))
* **boardgames:** list-first layout, creation form behind a button ([b47b90f](https://github.com/yannispgs/boardmate/commit/b47b90fa36d6aa5c29539727bbb1d8410e9ebf53))
* **boardgames:** merge the config page into the game settings page ([05f5e02](https://github.com/yannispgs/boardmate/commit/05f5e02bf56cae9ed7c4a8857f0092cde95443e5))
* **boardgames:** move the add/edit form to dedicated pages ([2a3bf8a](https://github.com/yannispgs/boardmate/commit/2a3bf8a479d05b91f43c2e067a29976ec90710fd))
* **boardgames:** move the logo picker directly below the tags field ([00d01a3](https://github.com/yannispgs/boardmate/commit/00d01a3d5eeb3446964ec8edf611f9bbfb7e33b3))
* **boardgames:** pencil icon for edit + logo via URL or file ([fc6ea44](https://github.com/yannispgs/boardmate/commit/fc6ea44feb5d746526089946db011e88b3182405))
* **boardgames:** set a game's round limit from the edit form ([9154f8f](https://github.com/yannispgs/boardmate/commit/9154f8f77e72b33f19862d44ecbf5a6c4ff1f145))
* **boardgames:** set the game kind and dice tracking from the form ([c483daa](https://github.com/yannispgs/boardmate/commit/c483daa593c10e9af99fe85e73e98a6768400eac))
* **boardgames:** style the logo file picker as a button ([04bca52](https://github.com/yannispgs/boardmate/commit/04bca52150714af0a1426883ae4b58a6030265ba))
* **boardgames:** trash icon for delete (consistency with players) ([a824242](https://github.com/yannispgs/boardmate/commit/a8242423d6870e2b75e257ac66d8fe2a1ae0c9a2))
* **configs:** adapter + formulaire de configuration schema-driven ([b4c48b7](https://github.com/yannispgs/boardmate/commit/b4c48b736ce1012bf5cd154631dadb7e66a734d5))
* **configs:** adapter + formulaire de configuration schema-driven ([9a35c1f](https://github.com/yannispgs/boardmate/commit/9a35c1fd0234a0dfb1cd2fc54c797b30724b2c9c))
* **configs:** define a game's configuration fields from the UI ([04641dd](https://github.com/yannispgs/boardmate/commit/04641ddf2ff5fd70255e1045aeb30bbf1c663e4d))
* **configs:** edit a game's default configuration from its settings ([f20945d](https://github.com/yannispgs/boardmate/commit/f20945da33473585c5e2d660caa413d7f6e99e62))
* **configs:** list-first UX, boardgame name, icon actions, duplicate ([450479a](https://github.com/yannispgs/boardmate/commit/450479aae817a2610187619dac90b3446d44681c))
* **configs:** put the boardgame name in the page title ([da150a4](https://github.com/yannispgs/boardmate/commit/da150a4757118f221fbd07248a439217dbfeb864))
* cooperative game end handling (shared victory/defeat) ([7f711bc](https://github.com/yannispgs/boardmate/commit/7f711bcd36aed65dcad77463b4cd89b8d1477d89))
* cooperative game end handling (shared victory/defeat) ([45985c4](https://github.com/yannispgs/boardmate/commit/45985c447b300ef67f89b0ae0b840747b33b1f3f))
* **db:** initial schema, RLS policies and storage bucket ([a56f2bf](https://github.com/yannispgs/boardmate/commit/a56f2bf56be01fd22c04f48a53d7c0263b008f0c))
* **db:** players are deactivated, never deleted (is_active + RLS) ([b7e875b](https://github.com/yannispgs/boardmate/commit/b7e875b9018d6490a8f367678b09dbcb9fa2e325))
* dismiss modals by clicking outside (except mid-entry sheets) ([25810b7](https://github.com/yannispgs/boardmate/commit/25810b7651a6e844226be60c0c88d369535f2ab8))
* **feedback:** "Retours" idea box + drop the dice tool from the menu ([5215c27](https://github.com/yannispgs/boardmate/commit/5215c27960bafadbd3c593dc53a592f9f37ac974))
* **feedback:** add a "Retours" idea box; drop the dice tool from the menu ([7104113](https://github.com/yannispgs/boardmate/commit/71041137f5d89a27c966218efd1c1bf5eabae003))
* fermer toutes les modales en cliquant à l'extérieur ([fc64b87](https://github.com/yannispgs/boardmate/commit/fc64b8728d46e04e879355dbaaaf9ee8932baf6e))
* **games:** abandon an ongoing game from the list ([e2ccc18](https://github.com/yannispgs/boardmate/commit/e2ccc186deb7859f56ea796ed5b10760aa78756f))
* **games:** adapter parties + logique de tour + funnel + liste ([14ea626](https://github.com/yannispgs/boardmate/commit/14ea626b9cc0ef20869242895ed2b41ff1dc72e8))
* **games:** adapter parties + logique de tour + funnel + liste ([c7e144f](https://github.com/yannispgs/boardmate/commit/c7e144f96eb000d6811e0d6b92e030dd2c2fc413))
* **games:** add Forêt Mixte and Wingspan (category-scored) ([c974e04](https://github.com/yannispgs/boardmate/commit/c974e046664eb2312b257a57f6e7c9814c4fcdb8))
* **games:** add Forêt Mixte and Wingspan (category-scored) ([2b66e70](https://github.com/yannispgs/boardmate/commit/2b66e701fadb397996e05394b6ae371502ec3aa4))
* **games:** player count + hover details on the games list (GameCard) ([4cbca49](https://github.com/yannispgs/boardmate/commit/4cbca4933be9d5d7ef851b7f77121bc19152d726))
* **games:** replace the dotted-underline hints with a styled Tooltip ([0f1de51](https://github.com/yannispgs/boardmate/commit/0f1de51ec49b619b5239665dd8f080d0282b97fa))
* **games:** rework progress label to "Tour" and surface the current player ([636aea5](https://github.com/yannispgs/boardmate/commit/636aea505abb5e017d5c6ef1a696150b368d5021))
* **games:** show the boardgame logo on each game card ([dd27226](https://github.com/yannispgs/boardmate/commit/dd27226bcd507889a54e142a21e9386319bf5bf8))
* **games:** show the player order inline on touch (hover has no mobile fallback) ([bb909f9](https://github.com/yannispgs/boardmate/commit/bb909f96010c635e711627b16ea97807b3c77d10))
* **games:** simultaneous play mode + Splito ([76605e6](https://github.com/yannispgs/boardmate/commit/76605e60f0b4acd518070ab75f54b503ba6e9ed5))
* **games:** simultaneous stats — per-player wait count + wait time ([8b6043f](https://github.com/yannispgs/boardmate/commit/8b6043fbf24f7818c1ef2d5c6a1700ced1d96374))
* **jeux:** éditer la feuille de catégories de points depuis le formulaire ([cbd9a63](https://github.com/yannispgs/boardmate/commit/cbd9a631547d7134937be1aca507bc13730fecdc))
* **jeux:** éditer le type de score depuis le formulaire d'un jeu ([bf7b5f9](https://github.com/yannispgs/boardmate/commit/bf7b5f94cc8f3a654dacba0f2ba97abfb00b1b8e))
* make the end-game button a solid yellow button ([6285c84](https://github.com/yannispgs/boardmate/commit/6285c845741d636a50f8b8254f6341761ba3da2e))
* **new-game:** confirm launch with an editable config recap ([2b35e70](https://github.com/yannispgs/boardmate/commit/2b35e707ec09ef689e04f478a5bae42bdefcb5bc))
* **new-game:** drop turn-order cues for simultaneous games ([abd0e61](https://github.com/yannispgs/boardmate/commit/abd0e61f58d08fb10a2a1899f2a39a6127498031))
* **new-game:** optional wheel of fortune to elect the first player ([1c17331](https://github.com/yannispgs/boardmate/commit/1c17331c98bcf8f5446b75028fb097fbe283e13d))
* **new-game:** récap + confirmation avant de lancer une partie ([f0e5229](https://github.com/yannispgs/boardmate/commit/f0e522949760667a7d342d6d927d565e36d49798))
* **partie:** bandeau « X monopolise le temps » ([8a502f2](https://github.com/yannispgs/boardmate/commit/8a502f24a8ec90f3850b57e58b0f2fc330b5b19e))
* **partie:** économie de batterie — chrono sobre, wake lock, écran sombre ([9fbfc8b](https://github.com/yannispgs/boardmate/commit/9fbfc8beb9529487b52b7c1c95f687d7ae052e39))
* **partie:** fin de partie après un nombre de tours fixe (Cascadia = 20) ([2d03d97](https://github.com/yannispgs/boardmate/commit/2d03d9765ccf8df2b078a32ddc9c6182c27d89ca))
* **partie:** statistiques de temps en direct pendant la partie ([f8c2443](https://github.com/yannispgs/boardmate/commit/f8c244369e3225937ac5fe5b98a0046022b4cb13))
* **play:** banner when a player monopolises the table's time ([c93b67f](https://github.com/yannispgs/boardmate/commit/c93b67ff630d6c0e8286a822fa77dc28c49b6543))
* **play:** bump paused glyph opacity to 25% for visibility ([2f98bc1](https://github.com/yannispgs/boardmate/commit/2f98bc12ac12cc7bffc634e84c36caecb21c9287))
* **play:** cap dice rolls at player-turns played; tighten timeline spacing ([25aa7bc](https://github.com/yannispgs/boardmate/commit/25aa7bc175e6f73b2b2a26b49a1a69d2ced69c93))
* **play:** count turn overtime with a pulsing alarm and per-player stats ([c6cb0d2](https://github.com/yannispgs/boardmate/commit/c6cb0d208736155db30dfb95cee592d0f6e0a8db))
* **play:** décompte du temps de dépassement + alarme visuelle ([d79bf7e](https://github.com/yannispgs/boardmate/commit/d79bf7e53c0ce81e584de02c28745bec6eabcc0b))
* **play:** dice-roll tracking with one-tap input and luck stats (Catan) ([08b2b8d](https://github.com/yannispgs/boardmate/commit/08b2b8d5d9932fd8820a91512e06691dda176afd))
* **play:** écran chronomètre par tour (anneau circulaire) ([d226bf5](https://github.com/yannispgs/boardmate/commit/d226bf5e2cfca516493d9ea20f590fd1de13fbd4))
* **play:** écran chronomètre par tour (anneau circulaire) ([bde43f7](https://github.com/yannispgs/boardmate/commit/bde43f766d9ea72c0fd994fe67b6331a59c085dc))
* **players:** adapter Supabase + écran de gestion des joueurs ([52aa370](https://github.com/yannispgs/boardmate/commit/52aa370c3f775d93eae3d95d916663cb74427569))
* **players:** cap player names at 20 characters ([bcc4a15](https://github.com/yannispgs/boardmate/commit/bcc4a15dacf93fd2bd49b6faa482115374f13597))
* **players:** confirm before deactivating a player who has played ([b68c155](https://github.com/yannispgs/boardmate/commit/b68c15532bce8de5827953c20680e897d637d451))
* **players:** creation form behind a '+ Ajouter un joueur' button ([892a75f](https://github.com/yannispgs/boardmate/commit/892a75fc27851d395b6d1183d7f0b0b8a68d02a6))
* **players:** deletable until first game, unique names, create confirm ([72388c4](https://github.com/yannispgs/boardmate/commit/72388c440f8723dbd0b65202fb8872e4e203c491))
* **players:** hide deactivated players behind a collapsible disclosure ([b45a7cc](https://github.com/yannispgs/boardmate/commit/b45a7cc318cede1a84f670ecc4345199d02ebdb3))
* **players:** limiter le nom à 20 caractères ([d98b55a](https://github.com/yannispgs/boardmate/commit/d98b55a26fa6d45ee7ef72c45762189d7d1482da))
* **players:** masquer les joueurs désactivés dans un menu déroulant ([7bdcab0](https://github.com/yannispgs/boardmate/commit/7bdcab0b67629ccbe68ea41d427240132fe92565))
* **players:** Supabase adapter + players management screen ([eaa0867](https://github.com/yannispgs/boardmate/commit/eaa086745669f9e7d1799cc11d6a227cf41e6d7e))
* **players:** suppression conditionnelle, noms uniques, confirmation à la création ([bca1611](https://github.com/yannispgs/boardmate/commit/bca16115e0a58a63935c12656631bcca3dd25844))
* **players:** trash icon for delete + drop 'never deleted' copy ([a8180db](https://github.com/yannispgs/boardmate/commit/a8180db0bc6ee67ebe45b86f8e0501055e94aaaf))
* **players:** use eye-off/eye icons for the deactivate/reactivate toggle ([23e2fde](https://github.com/yannispgs/boardmate/commit/23e2fde00066726bf4757dfe7acef9ed515712bc))
* **play:** fixed-length games end after a set number of rounds ([d901bac](https://github.com/yannispgs/boardmate/commit/d901bac3e173eb6f4d5b93a9004b5ee3d92243e8))
* **play:** live in-game time stats behind a side button ([5bf15d8](https://github.com/yannispgs/boardmate/commit/5bf15d8c23b9126081d3f82565ff31506d257556))
* **play:** live time-monopoly banner (updates + clears) ([4e7a8c6](https://github.com/yannispgs/boardmate/commit/4e7a8c66e8133bb4640571325c4be7de45fec811))
* **play:** make the games-list cards link to the play screen ([f4df2a7](https://github.com/yannispgs/boardmate/commit/f4df2a73b60a7ec0d81441cf00694ea5664cbbb9))
* **play:** make the time-monopoly callout a live banner ([445be2d](https://github.com/yannispgs/boardmate/commit/445be2dba3a905974ea05b987c56385b15747bc7))
* **play:** move the turn ribbon to the top and enlarge it ([c6886e4](https://github.com/yannispgs/boardmate/commit/c6886e4a85e8aa7b04dc995b0c5081097f259787))
* **play:** per-round turn-time schedule (increasing timer) ([7613a35](https://github.com/yannispgs/boardmate/commit/7613a35e3d2ef82607b951f65e3b7b84aa9748e2))
* **play:** per-round turn-time schedule (increasing timer) ([902973f](https://github.com/yannispgs/boardmate/commit/902973f25bb989c1db8228171a035a0dc575637a))
* **play:** podium icon for the scores side button ([a454d54](https://github.com/yannispgs/boardmate/commit/a454d5410883098f9a180c430c7ea77ddfcc41c7))
* **play:** real beep/ring sounds + fix ribbon going black mid-transition ([162a12e](https://github.com/yannispgs/boardmate/commit/162a12ef5509fa544a1171ef42ac61029760c83f))
* **play:** redden the time-share bar as a player monopolises the time ([6f5a8e0](https://github.com/yannispgs/boardmate/commit/6f5a8e03d30260029cb40034354d2bca6669114b))
* **play:** save battery — coarse timer, wake lock, dark play screen ([d7ef897](https://github.com/yannispgs/boardmate/commit/d7ef897d764871e76883dbb1151856cace5ef16c))
* **play:** softer last-10s ticks, paused styling, m:ss readout, ended list ([6d29efe](https://github.com/yannispgs/boardmate/commit/6d29efe01c7eaba7520585461153894ae4373b24))
* **play:** stop the turn ribbon at the round limit with an end flag ([ce0f134](https://github.com/yannispgs/boardmate/commit/ce0f1341c3d2d87f44b96d600533b3dd13552303))
* **play:** tally-style dice grid — one lane per value, scrollable, ±1σ luck ([a5f4d3d](https://github.com/yannispgs/boardmate/commit/a5f4d3d96f60c3ea30e93572112dc8e264f36869))
* **play:** track dice rolls with one-tap input and luck stats (Catan) ([2a2969b](https://github.com/yannispgs/boardmate/commit/2a2969b3de03f3b8c6ed5d626245456c39e5e612))
* **play:** turn order as an animated chevron ribbon (TurnFlow) ([995dbf9](https://github.com/yannispgs/boardmate/commit/995dbf99542970a61e67c192d8fb727ebe21d69d))
* reveal end-of-game time & rhythm statistics ([0457ae2](https://github.com/yannispgs/boardmate/commit/0457ae2953f9b708e507c87410f133bc3fac47e7))
* **scoring:** align sheet columns, pin biome bonus, empty-start reveal ([34a93c7](https://github.com/yannispgs/boardmate/commit/34a93c7c1ad986f0a34521b95b4d47c3692f0929))
* **scoring:** category scoresheet with a ranking reveal ([bffa3f5](https://github.com/yannispgs/boardmate/commit/bffa3f59a966be61bc3bb888ddf6af0eceb88e01))
* **scoring:** colour dot next to each category label ([b71fb38](https://github.com/yannispgs/boardmate/commit/b71fb382521d214d0261d6f6c8c4ddd58295161a))
* **scoring:** comptage par catégories + révélation du classement ([7be534f](https://github.com/yannispgs/boardmate/commit/7be534ff88199419d39f9d6861cc3c1c9543fdfa))
* **scoring:** double-entry category sheet with live biome placement bonus ([4f2a0e2](https://github.com/yannispgs/boardmate/commit/4f2a0e271f56e486dd4564288dbf5f16d1e4383d))
* **scoring:** drop the native number spinners on score cells ([8559b61](https://github.com/yannispgs/boardmate/commit/8559b61a0ace47554c3cf0d6cde755578c612480))
* **scoring:** enter multi-point totals and confirm the winner at the target ([58161fe](https://github.com/yannispgs/boardmate/commit/58161fe8a2ff250d4114ebc30eacba90ada52a35))
* **scoring:** final-total scoring — enter scores at the end, winner by total ([f6c7d05](https://github.com/yannispgs/boardmate/commit/f6c7d055b6fa35f0dfbf2934002e9ab1f7f3a576))
* **scoring:** freeze the category label column on horizontal scroll ([718d903](https://github.com/yannispgs/boardmate/commit/718d90319e54b01ac27180d7ef432f41e32fd780))
* **scoring:** historique de score + courbe d'évolution ([79ade95](https://github.com/yannispgs/boardmate/commit/79ade95e127dbea81d16112b4f843a00680a0ada))
* **scoring:** live scoring + threshold win condition (reach X) ([f97c5f5](https://github.com/yannispgs/boardmate/commit/f97c5f57cae3922bd7a6c4b525ef8bc5fd0d12ac))
* **scoring:** points par jeu — en direct (seuil) ou en fin, avec conditions de victoire ([d3b09ea](https://github.com/yannispgs/boardmate/commit/d3b09ea64a769dcbfc64e0c6e0c36524e0a865ab))
* **scoring:** record score history and chart its evolution ([e5c4f74](https://github.com/yannispgs/boardmate/commit/e5c4f7444dd4fa6f9a81cf54e2b2a35351112455))
* **scoring:** require every cell before totalling the sheet ([f1dffeb](https://github.com/yannispgs/boardmate/commit/f1dffeb5dcf4e51c6a0c526e2bf484173c40c48d))
* **scoring:** score sheet behind a side button, floor at zero ([407e073](https://github.com/yannispgs/boardmate/commit/407e0733f66c4f7d9205276b7a82d138228bfbbf))
* statistiques de temps en fin de partie ([08dce33](https://github.com/yannispgs/boardmate/commit/08dce3354cf04aa3b0741234fb2b5b406fd326dc))
* **stats:** add point + tour axes and an objective line to the score chart ([6e38267](https://github.com/yannispgs/boardmate/commit/6e382676c433857da7544ce992255f2d6ab01a10))
* **stats:** aggregated dice distribution + searchable token-selects ([c3fafc4](https://github.com/yannispgs/boardmate/commit/c3fafc4eb0a44991cdcda8f326f2cfd3e3960883))
* **stats:** compact sortable player table (win rate / games / time index) ([b4b3e32](https://github.com/yannispgs/boardmate/commit/b4b3e323b70fca633cf96f4574724841d2f634f6))
* **stats:** end-of-game turn-time evolution chart ([a061f13](https://github.com/yannispgs/boardmate/commit/a061f1301254855d13798cacac2ab10e38ae1f66))
* **stats:** global statistics — Joueurs / Jeux tabs, per-player detail, dice distribution ([4f8bd46](https://github.com/yannispgs/boardmate/commit/4f8bd46415eee041499733790e74639928d826f6))
* **stats:** global statistics section with boardgame & player filters ([da1b3a6](https://github.com/yannispgs/boardmate/commit/da1b3a6ac474db05c37b81c4cd366073afed47cc))
* **stats:** graphique d'évolution du temps par tour (fin de partie) ([64ef51c](https://github.com/yannispgs/boardmate/commit/64ef51c22af5dee9faca4181256aacf760a7508f))
* **stats:** keep only the game count globally; move duration/rounds per game ([1728c6c](https://github.com/yannispgs/boardmate/commit/1728c6c92bcfb2b68e7cfcfdb95c69d99e70af4f))
* **stats:** make the end screen fill a full viewport before the stats ([a70d36e](https://github.com/yannispgs/boardmate/commit/a70d36e5327302c3f069b70f56f7dda3d92d3ee1))
* **stats:** make the Joueurs filter a presence filter on games ([6ab103f](https://github.com/yannispgs/boardmate/commit/6ab103f7c8dea47288a4913e97ba9538c87b7d7e))
* **stats:** per-game score, normalized time index, drop global turn mean ([b46bc22](https://github.com/yannispgs/boardmate/commit/b46bc2213d35a554afa12669498de20b70830ee1))
* **stats:** pinch-zoom and pan the score chart with pinned axes ([d24226d](https://github.com/yannispgs/boardmate/commit/d24226d80b5eff5b4e33253de40ac78974c1de87))
* **stats:** restructure into Joueurs / Jeux tabs with per-player detail ([d3c9dae](https://github.com/yannispgs/boardmate/commit/d3c9daedfbef9d42cd33a69ba8b16c76d7dfc1c2))
* **stats:** tag score changes with their tour and step the curve ([319e3ea](https://github.com/yannispgs/boardmate/commit/319e3eaa41eaa13eb29662defd7722a9582441d5))
* **stats:** track pauses; drop the "durée réelle" / "hors-tour" tiles ([7137b71](https://github.com/yannispgs/boardmate/commit/7137b7127606f92e72695822d7e31e4ba624d1cd))


### Bug Fixes

* address the SonarCloud findings that are real for our setup ([b92da60](https://github.com/yannispgs/boardmate/commit/b92da6020c91c514aa1515601c0ef7671cccd78c))
* **auth:** accept configurable OTP length (6–10), not just 6 ([e5ebeeb](https://github.com/yannispgs/boardmate/commit/e5ebeeba219f4f7f6cdfbb912dae36ef037a5bd4))
* **auth:** resend code button now actually resends ([17738fa](https://github.com/yannispgs/boardmate/commit/17738fa49f1d072980364e750b43fb3e0703cb3a))
* **boardgames:** in-app confirm dialog instead of window.confirm/alert ([977f2cd](https://github.com/yannispgs/boardmate/commit/977f2cde390ebd6ee2b276402597c549964a0b47))
* **ci:** install Chromium in the WebKit e2e cell for the setup project ([73bfe55](https://github.com/yannispgs/boardmate/commit/73bfe5512b94cd7200536bfe4f18f8b47d2a94a2))
* corriger les vrais points SonarCloud (dont retrait des void) ([cacd880](https://github.com/yannispgs/boardmate/commit/cacd880918ed739c03c0d2abd2599d6affe943c0))
* **db:** grant table privileges to anon/authenticated (hosted projects) ([85816c6](https://github.com/yannispgs/boardmate/commit/85816c6c4dc8f92745a1160e9795731c78e8bed7))
* **deps:** align vitest and @vitest/coverage-v8 (4.1.9) ([6332db8](https://github.com/yannispgs/boardmate/commit/6332db8db81544a0f6796b0aae00fcbbfcb1250a))
* **deps:** aligner vitest et coverage-v8 (répare la CI des PRs) ([f398a8e](https://github.com/yannispgs/boardmate/commit/f398a8e08607534a384e6d62ea080374bd2cf1ed))
* drive turn timer with requestAnimationFrame ([1be52c3](https://github.com/yannispgs/boardmate/commit/1be52c310a575230781d2bc708adde452937931c))
* **e2e:** repair main — play-screen spec still called startGame ([0a4827c](https://github.com/yannispgs/boardmate/commit/0a4827cc88df957ba23c9b600e7c32d6adf52278))
* **e2e:** use funnelToPlay in play-screen spec (main was red) ([1e7a5ce](https://github.com/yannispgs/boardmate/commit/1e7a5ce35d062185bad69dbe57775b559da6b380))
* **games:** map new boardgame/player fields after merging main ([efe9645](https://github.com/yannispgs/boardmate/commit/efe964515b68d56e49c800f7dc9ae5b64254814e))
* **games:** parties terminées — afficher le vainqueur + le nombre de tours ([d7eab2a](https://github.com/yannispgs/boardmate/commit/d7eab2a46bb06df3595bf2b40e8d342cdc9b5c0d))
* **games:** show winner + tours on a finished game card, not "au tour de" ([5718330](https://github.com/yannispgs/boardmate/commit/571833075c9916aa1e11ada4acfe86042c9e2c4a))
* hold each countdown second so device stalls never flash a number ([d5e3afa](https://github.com/yannispgs/boardmate/commit/d5e3afa09728c541e5c60704f88f80c646dc9c8e))
* **play:** align the play-screen progress label with the games list ([3165361](https://github.com/yannispgs/boardmate/commit/31653614401920acf4d58ad0447ad8bdd6db1482))
* **play:** also hide the who's-up block when the score form opens ([8376139](https://github.com/yannispgs/boardmate/commit/8376139902ce3d5d5e4ec521c621827a4944cca5))
* **play:** animate ribbon via left instead of transform (WebKit black flicker) ([8c1374a](https://github.com/yannispgs/boardmate/commit/8c1374ae9dd2b083e8e70f1c9afbfa17cf500e5a))
* **players:** in-app confirm dialog instead of window.confirm ([c99d786](https://github.com/yannispgs/boardmate/commit/c99d786ccee729b575634db4cb872b24c05123a4))
* **players:** render /players dynamically to fix env-less CI build ([7637a8a](https://github.com/yannispgs/boardmate/commit/7637a8a4f60116974741d719f843019ee2fe4f67))
* **play:** keep the timer on the final turn, hide it only when scoring ([1fc0b8b](https://github.com/yannispgs/boardmate/commit/1fc0b8b02ee4030083a8485bd53c89d9a715ee46))
* **play:** reliable countdown beeps on mobile (shared, unlocked AudioContext) ([75d162a](https://github.com/yannispgs/boardmate/commit/75d162ae879193699ee5d2184afb0aca0bf4fd39))
* **play:** show the roll-cap note only after an over-tap, not on reaching it ([4b7593a](https://github.com/yannispgs/boardmate/commit/4b7593a6d316769852d693c761126ff8848c0816))
* **play:** smooth ribbon transition + audio unlock on iOS ([45ff2e8](https://github.com/yannispgs/boardmate/commit/45ff2e81ad55f5ea9ccf90798b40d1bdcd9f7de5))
* **play:** stop the countdown promptly — on advance and at the final turn ([290c6eb](https://github.com/yannispgs/boardmate/commit/290c6eb2a0a9ce1d2ea47f4932c70d0e881f5859))
* **play:** TurnFlow — hide passed round bar + smooth slide on mobile ([ddf0262](https://github.com/yannispgs/boardmate/commit/ddf026234e80d90537e7a2e26518110092ca813b))
* **stats:** drop the abandoned "manche" concept, use "tour" for a table cycle ([f030df0](https://github.com/yannispgs/boardmate/commit/f030df01993b559c602273ae40db850cba05936a))
* **stats:** end screen sizes to lvh; winner centred, buttons lower ([799a29e](https://github.com/yannispgs/boardmate/commit/799a29eda43bd46f1c2da74fa96048a4c2ec4ca2))
* **stats:** make the select box open via a real button, not a clickable div ([da43b64](https://github.com/yannispgs/boardmate/commit/da43b64a2e721f6ed9f8314d49c63d43c36ddb35))
* **stats:** no NaN pauses; drop the pause tiles when there were none ([27c0c82](https://github.com/yannispgs/boardmate/commit/27c0c823df0c320cfef4c3e804f0681d464f533e))
* **stats:** raise the end-screen buttons a bit (pb-16 → pb-28) ([0cbce00](https://github.com/yannispgs/boardmate/commit/0cbce003f8175bdcd0bdd1d05bb0b92f55cf9cba))


### Reverts

* drop /players force-dynamic now that CI provides build env ([4a54ee3](https://github.com/yannispgs/boardmate/commit/4a54ee304c0c7dbb1ebcc4d3f1f8aabc423276c3))


### Miscellaneous Chores

* graduate to the first stable release (1.0.0) ([1e3f032](https://github.com/yannispgs/boardmate/commit/1e3f0320e82a8b7e5485b6b943e933f4ced379c6))

## [0.2.0](https://github.com/yannispgs/boardmate/compare/boardmate-v0.1.0...boardmate-v0.2.0) (2026-06-10)


### Features

* add foundation (domain, config validation, repositories, supabase client, PWA) ([2df98e7](https://github.com/yannispgs/boardmate/commit/2df98e7ac5b7fa5b080d6082e3fd88c46130bbee))
* **db:** initial schema, RLS policies and storage bucket ([a56f2bf](https://github.com/yannispgs/boardmate/commit/a56f2bf56be01fd22c04f48a53d7c0263b008f0c))
* **db:** players are deactivated, never deleted (is_active + RLS) ([b7e875b](https://github.com/yannispgs/boardmate/commit/b7e875b9018d6490a8f367678b09dbcb9fa2e325))
