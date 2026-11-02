# Revisão delimitada: primeiro acesso e prévia CGU

Verificação em 02/11/2026 no worktree isolado `codex/estudos-first-login-release`. A revisão cobre apenas os caminhos abaixo e os cinco dossiers consumidores. Não é revisão semântica dos conteúdos CGU.

A KB começou com 605 erros legados e ficou com 601 após conciliar quatro documentos já inventariados. Nenhum erro novo foi introduzido. `npm run kb:snapshot` foi executado e bloqueado por links históricos ausentes; o snapshot global permanece intacto, com seu drift visível. Não foram restaurados artefatos históricos alheios para contornar a checagem.

Validação: Flutter 364 aprovados/4 skips; analyzer limpo; iOS/Android nativos aprovados; backend 1798 aprovados/193 skips; gerador SQL 49 aprovados; helpers de release 29 aprovados com rede simulada; ensaios PG17/PG15 e 19 checks HTTP/RLS do CGU em scratch aprovados. Black 115 arquivos aprovados; Flake8 nos Python rastreados aprovado. O guard `frontend check:boundaries` inexiste nesta main e sua execução foi registrada como indisponível; nenhuma superfície Svelte mudou.

Dossiers revisados: SUB-frontend, SUB-security, SUB-backend, SUB-data e SUB-ops. Estado produtivo exige os recibos específicos de import/rollout/postflight; os resultados locais não comprovam publicação.

| Caminho revisado | SHA-256 |
| --- | --- |
| `.claude/skills/testes-acompanham-codigo/check.sh` | `f0361fda4160e8e687b649463e7524b942188b450f508cdb0da90a422b42a562` |
| `.claude/skills/testes-acompanham-codigo/SKILL.md` | `030fc84e22ad181278f350f0b4e11328f5df2c78bcafe0929864d3da56cd2e7c` |
| `.github/workflows/dependabot-auto-merge.yml` | `ea44eb1f413c7cb0019b772e10c9f9939b7df295d8fc0b72e0c6870aad95cf59` |
| `backend/tests-ts/studies-production-comments.test.ts` | `c979c207708a74c23931320ad738f4466651cd3fc17eeaf48947e41341b897e9` |
| `backend/tests-ts/studies-correct-solution-equivalence.test.ts` | `56072a0f918c6919c49b65ca31319e9046de0d5b71164deaa340a2553e0dab7c` |
| `docs/nofluxo-dos-estudos/evidence/cgu-production-20261102.json` | `cfbcfe0817dd81a794aa5753db94339a214c1cb488446c9dabc1e4cf604ffd18` |
| `scripts/studies/test_cgu_preview_taxonomy.cjs` | `6744f731daae785256e121e5d249735ef419ba47c074cca90bac58e38b9b5e3d` |
| `scripts/studies/cgu_preview_taxonomy.cjs` | `b8c9497597383e329a8ba50e9013a5dfcf91837636a5a4b1708c1d5d623de09e` |
| `scripts/studies/test_review_bootstrap.py` | `7af404490f1830ad542f8e397d9f706032468d1778d78afcc4b855de4259a2b3` |
| `scripts/studies/test_local_bootstrap.py` | `967ceaddc6883e030444d340588f69ad1a2e02ef32bb955f8e2d8f0be180181a` |
| `scripts/studies/local_database.py` | `c889a00b744d56853ae2e13bf208b3b8e082d791206baba3901e527d9ab75607` |
| `.github/workflows/pipelineCI.yml` | `9fe14df28223547d27d7fda7626e18a8dfe31017c4ae2e175103d49d08eeae4c` |
| `backend/package-lock.json` | `ddaaa913a8d35bd00f42e82490649c50ad98cc6b41f4cfbc42c9db19b72bffd6` |
| `PROJECT_WIDE_DECISIONS.md` | `5e04dc7beb5ee22e4364b95bdf79e6454873c1a9d18f25d0eda4d8f75ce42425` |
| `backend/src/services/studies/community.ts` | `2a12187e6b5aeab858a47ca0242e7bbbcfda8371618214bb41a9aad2999a664c` |
| `backend/src/services/studies/learner.ts` | `d876dde3ef7bf4b89f2c2c4e64d627a1800ab4553d67e012d3e3dd9e5c506d2d` |
| `backend/src/services/studies/production.ts` | `3b5fcc09d5300288eb2b68d16ef3d7fc6b0e79ed64d8d5cafac5327679862d7c` |
| `backend/src/services/studies/runtime-target.ts` | `97a6c4273994e0fa7ecd8ab94c3362681df09e00452cb842245fb309b459257e` |
| `backend/src/studies-production-http.ts` | `c4e8e1d5b6889ce7fc9bb0445395ddc86e2a3ea15a56eb7050b5b5d98cced7c9` |
| `docs/kb/_provenance/document-inventory.csv` | `71a2385af9c7e317a7d6fab5e122ecfa272543bc30dc1b18100e162bb287b463` |
| `docs/kb/subsystems/auth-security-and-privacy.md` | `52c32ec0f71adbbc0e5ad7779dc7b635a3bd97a2c7bef248d183405fa5183d3c` |
| `docs/kb/subsystems/backend-api-and-motor2.md` | `a87d87768d1654e98e444671b8c270c1409b87a1d6247f9274106858eac040c7` |
| `docs/kb/subsystems/data-ingestion-and-schema.md` | `6c323f8d87681841cd1bce7a7ae599fd99bed444a0dd21c2fd5f1a1b69fb8f9b` |
| `docs/kb/subsystems/deployment-ci-and-operations.md` | `d6768d97863810f2b0eafab2b9ffa789784bc00e28673eb642af8a92aa2758d9` |
| `docs/kb/subsystems/frontend-and-academic-planning.md` | `94820d78bd971d9211cc88f91b433ab096ed6e3ba23f9807163d7af70e09aa1d` |
| `docs/nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md` | `518c39d64d4e61561bfabeb5e2702e7fe2c3541865a8a318b3b09c4018ca31d0` |
| `docs/nofluxo-dos-estudos/PRIMEIRO-ACESSO.md` | `aca57c498ae913eec367f35bd1bd93f8d3af2c65d61dc88c015c7e7218a66054` |
| `docs/nofluxo-dos-estudos/evidence/first-login-20261101/android-cgu-current-empty.png` | `c9b61de1a94eeec27178fe3b17b886359b74d62b5859a1ff90b7221d19e57d80` |
| `docs/nofluxo-dos-estudos/evidence/first-login-20261101/android-goal.png` | `65dc9dab95f367edcf49f9be332609666362d15fb6bbf7adf8f615c26cbead2e` |
| `docs/nofluxo-dos-estudos/evidence/first-login-20261101/ios-cgu-fixture.png` | `f936627645dac4972f29aba1ee881fb6ca0d60b5da6eb1a137f838fc323226d1` |
| `docs/nofluxo-dos-estudos/evidence/first-login-20261101/ios-faculdade-catalog.png` | `5019c30c7bc548c5f81e7a8d88a0c853cf0180432ddb58aa29b509fe7a72c1f8` |
| `docs/nofluxo-dos-estudos/evidence/first-login-20261101/ios-goal.png` | `d57ee780b7b67c97811975781c96d47adb37c36f1c06e0fe45360112df6b19c9` |
| `nofluxo_estudos/.gitignore` | `9ac0f275fe0a335fa3e6d5c2c74a30d6b1a541a43939c8aec01c0fd160b4f03c` |
| `nofluxo_estudos/README.md` | `38efcce372b8171064c9ce97ef2e00c42fbb942d078f18a818ccd3c48bb71ca6` |
| `nofluxo_estudos/android/app/build.gradle.kts` | `89a90c45d12699e39ad4c690ab9b8ca2c91ee271d51e1897c02996db6b5fb111` |
| `nofluxo_estudos/android/app/src/main/AndroidManifest.xml` | `0b30a9c24b1fa350813148ba06a4f7f0d9bc8c338e9c5e26605a334f485c2135` |
| `nofluxo_estudos/assets/auth/README.md` | `7a4cf4e7c161086080cb4a190a1ddc36316aadbdfa53a256372bbbdd9ca862f8` |
| `nofluxo_estudos/assets/auth/google-g.png` | `d1ce9c2af0b10a7333abc99bc706f9a6a199e5b65bf3e3009624f076b8638e6a` |
| `nofluxo_estudos/integration_test/registration_production_test.dart` | `4d75a9ab0cc66ca6a8c5ef5f8ebba84940ede0ae47d95003f21e66b618ce4e39` |
| `nofluxo_estudos/integration_test/social_entry_journey_test.dart` | `42f7cd0654df597f6bd834d6696f38fd2291222a06af83383a9a693fab5e060a` |
| `nofluxo_estudos/integration_test/study_setup_journey_test.dart` | `59b1d3e0ba85998abe31ed4bb43b5ade8d981f6c36b2a8df8f86a371c5ac98f1` |
| `nofluxo_estudos/ios/Flutter/AppFrameworkInfo.plist` | `e87ae089c89689e52111f3d33bcbf8e32b318bfe479dcba29e220c46cac479d2` |
| `nofluxo_estudos/ios/Podfile` | `84fc95426fd54ca53f313c77ff963573e08ea47f4d97110c8e18b0e57c0e2175` |
| `nofluxo_estudos/ios/Podfile.lock` | `166b3d45778594af39446bafac5f96f294e69ec0e9f1441b799afbe475cb3133` |
| `nofluxo_estudos/ios/Runner.xcodeproj/project.pbxproj` | `3d5d7bdd264c93f27c0c0d75b4165dec9193dd848dece39639968e9e22d42b32` |
| `nofluxo_estudos/ios/Runner/AppDelegate.swift` | `d6ddfd2acc64c2bdb0bde00f1341ca5e6116279a3148bc3f4e30d486bed4f674` |
| `nofluxo_estudos/ios/Runner/Info.plist` | `90ea6a3df33ac29408b5b7dab0f4e1d0ccab295e9415742632648deae7f2450a` |
| `nofluxo_estudos/ios/Runner/Runner.entitlements` | `6053c58f57ac44fdbf91e077f37285b6268f5bafe79266a774c009ec8252bf11` |
| `nofluxo_estudos/lib/data/account_deletion.dart` | `f3833e3bd102612f15d0480e32cc10a54d6eb640061049b072ea5b662f6a2909` |
| `nofluxo_estudos/lib/data/app_version.dart` | `ead6e8d8a761d88cc1175f94219be3f8392db33ce2cb3a78951d74ff79e442ec` |
| `nofluxo_estudos/lib/data/apple_api.dart` | `18989904915d58306309a4b4e4e78018954864e39213f47604ce5474ebdd442d` |
| `nofluxo_estudos/lib/data/auth.dart` | `ecaf416799f03036f3bce2cede7caaf223f1e58c75f4f0d4327fa99676578caa` |
| `nofluxo_estudos/lib/data/controller.dart` | `00d7142f009ede07f50e8a8dfd6f33bb85383cdd13b9b653705c667f9c85c039` |
| `nofluxo_estudos/lib/data/links.dart` | `bf2bed06c36aed47737fae908934f908a1239a8689cd9fb1978fb269f66dc5a7` |
| `nofluxo_estudos/lib/data/social_identity.dart` | `7f6d5e45940acae6daffbe0f87a8738185d6752a6a9e73d16b7fa11e59d2e9ef` |
| `nofluxo_estudos/lib/data/store.dart` | `3035d5fe47e167d6a7b089cf9e855603ff801f0d91876447f136faa66f5896e2` |
| `nofluxo_estudos/lib/data/study_setup.dart` | `892e8c509f47af3c35770b162f8a2ca29f778533344d36ec781f58a021942f3a` |
| `nofluxo_estudos/lib/main.dart` | `5909c0c8fc15f00f5e246fa86d92386073601642ca27dfdb995215cfbf1ce2db` |
| `nofluxo_estudos/lib/ui/account_deletion.dart` | `9844b0eb77cff834b5cdcca7f9f2b92f52db9cf9507f4ba870bc178e30614526` |
| `nofluxo_estudos/lib/ui/register.dart` | `eebfeb8264c1484a5ef32b60a48267b65f41eed1eddc4f1a150742d1ee6d173c` |
| `nofluxo_estudos/lib/ui/screens.dart` | `568c64ff8b2b566ec22659f80b4303b5f2b3565fa200171c04afc4cc6d7ad4de` |
| `nofluxo_estudos/lib/ui/social_sign_in.dart` | `2e80f623498dcaf24e678dd2c6c9c6f2cdb6aae8bd5ccafb3b864ee93a805505` |
| `nofluxo_estudos/lib/ui/study_setup.dart` | `20b465fd88e3ced20f3ce36b70ab6735cd54d376950c60e48b2ce520ba4d9bfb` |
| `nofluxo_estudos/lib/ui/theme.dart` | `c27b729118355e586115b943239839ad5e7d5a583c7c1132ff3a75182962a874` |
| `nofluxo_estudos/pubspec.lock` | `59c49bda2742a872a8b034b24ef097ebe69c063c4bcacdebffda285f55d398bb` |
| `nofluxo_estudos/pubspec.yaml` | `182803a920f8d7ffd636775c021f33982ff66cf79103bd88fd4f2509a66fa29d` |
| `nofluxo_estudos/scripts/build_aab.sh` | `4d6ce985b0fa544ac008a94133341e181ceec5157430f4e0dbcfc4071b6f3e2b` |
| `nofluxo_estudos/scripts/build_ipa.sh` | `165779d2d21e0f95ebeef525c0087c4a6852231519979079d3ce13e1e387a3f3` |
| `nofluxo_estudos/scripts/deploy_android.sh` | `f7d8aec851ef8c4f370800fe65575750150c5e8baf747e4dba35bec70a117b24` |
| `nofluxo_estudos/scripts/deploy_ios.sh` | `b1659964fae0d1d1d0d6ee6f8fe5714b9972ce159869cc5b1469f8eecf71adaf` |
| `nofluxo_estudos/scripts/play_upload.py` | `f1b180ab3115a8ab6eed0d0f1e39f78f21d79daa9a81d43761e888f5e7451907` |
| `nofluxo_estudos/scripts/release-notes/1.0.1.pt-BR.txt` | `182f131ef365022719a00e64936108b80f34c4636c2d103a2c1d90bec25d07ea` |
| `nofluxo_estudos/scripts/release-notes/1.0.2.android.pt-BR.txt` | `aaa38d16cabbd68d2f578ae0e90cacd578e8c040d09fbfb277c4a76a1e466b15` |
| `nofluxo_estudos/scripts/release-notes/1.0.2.ios.pt-BR.txt` | `95b8a00871724442f8fc19e072e972f3f67f5395a4ffc917fcceb01d6ecb1c4f` |
| `nofluxo_estudos/scripts/release-notes/1.0.2.pt-BR.txt` | `1a60db00b529693272296b3b156e7be8b440a711b8fa43cab14755e645ec4ee7` |
| `nofluxo_estudos/scripts/release.py` | `671511bb77342077884af160bc333eb92c0389998cb3196d0d718a22663560fa` |
| `nofluxo_estudos/scripts/requirements-store.txt` | `1ff66df723cf096370cc6475f0eb4a59407250ee007142329669a1d16cae9e10` |
| `nofluxo_estudos/scripts/store_release.py` | `4631630403c705610bba42954059ec50f73fbef1c128660c36982dfd0b1af080` |
| `nofluxo_estudos/scripts/test_library_upload.py` | `012fab5aee8403f70606fcd178f031d081f03b5458c9ab37dbac7351daf79c86` |
| `nofluxo_estudos/scripts/test_release.py` | `57feafaee927320ba433f3496d440f053cb99b3bf90e2fb695628774b3322ad1` |
| `nofluxo_estudos/scripts/test_store_release.py` | `7c6bad60c6be59c8b0c7b5e9e7957d73d159eae21c1d736d836db14161d961ba` |
| `nofluxo_estudos/test/account_cache_deletion_test.dart` | `c498047b30420a8ef9c1afb44b4ae4f464457674a9e99c84dfed9fd16909626d` |
| `nofluxo_estudos/test/apple_deletion_test.dart` | `dbe290797d566886329579d7b340bc4dbd2198b65acd47c8a4773723f7e8b5c6` |
| `nofluxo_estudos/test/auth_setup_test.dart` | `850877eb135d248d95e21f6aed46efd161165e19569108c4ddd5e7e72e7fb01c` |
| `nofluxo_estudos/test/registration_test.dart` | `d43c2299b7ab69da184efbfe59794b838d7a90d9e8b55e873856c6515b621ae9` |
| `nofluxo_estudos/test/review_test.dart` | `2a92d52635ff5f43d45f1f6bd6b6e25d37a0f48455d7d913c1e351acf65ac25e` |
| `nofluxo_estudos/test/social_auth_test.dart` | `415250ed9059ad9cfc0ed3bb706154dc89c3126ff74462b4ec034e67c7f534ba` |
| `nofluxo_estudos/test/study_setup_test.dart` | `21de84271bab1b2cc8ca927073122d3845d2f0dc0ee3e91fd025babf7f83398e` |
| `nofluxo_estudos/test_driver/social_entry.dart` | `895bc54a7980e012268c92453bdca143d73d71f198893498b10f59f083468af4` |
| `nofluxo_estudos/test_driver/study_setup.dart` | `8a7b66df80002ee63c7487cca2486ae4ed5ee0c1b4cf97cb67931b1c652cbb43` |
| `scripts/studies/apply_cgu_preview_schema.cjs` | `b42ff1ff04d0ee89c879a0ee4aa1f2968458b45bd540e07639f12923ad37e248` |
| `scripts/studies/build_prod_apply.py` | `0a9de6a5e068f4653ec9ba9abca3daa5cb8fa05cc1afc4f5330335a2a082a876` |
| `scripts/studies/check_cgu_preview.cjs` | `7cff82e5253bb8356dd793d608eb1fd769e8f2b73476d38a3688f2690ec383c8` |
| `scripts/studies/export_cgu_preview.ts` | `46c6429cc23d6ddbaf17abad4c09e96b6481f92d38dce1a4c30567216f7f358c` |
| `scripts/studies/import_cgu_preview.ts` | `2bd12c434144fb0c14f496d1f0df7bb99903976047fa477e4eb5a84dbac20abf` |
| `scripts/studies/test_build_prod_apply.py` | `c9b819ae0bbb2ec8a68c6e555b6f9f193f56ab980be3e7b186f16302493e0525` |
| `supabase/migrations/202610120032_study_cgu_maintainer_preview.sql` | `bd055a11ef1ff83c2d70978b897fcda68b78f4befa0e91d21c383c72b4655aa7` |
| `supabase/prod-apply/study_chain_bfbc18d88009.psql` | `f024ab15d58039c09f68be2ad4dfd8603a604658427ff5c44f8b4169f7bf8a15` |

Hashes acima provêm exclusivamente dos blobs Git do commit congelado, não de edições concorrentes do worktree original.

Correções CI: bootstrap com inventário Docker e 79 testes de guard aprovados; paridade Unicode fixada em Python 3.12; audit de produção sem vulnerabilidades após atualizar somente dois transitivos do lockfile. Sem migração ou deploy produtivo nesta etapa.

Colisão de taxonomia detectada com recusa antes da publicação: CGU passa a usar namespace próprio para UUIDs/revisões da taxonomia, com duas regressões Node no CI. Enunciados/gabaritos/contratos não são alterados; novo ensaio e CI exigidos antes de retomar o import.

Publicação verificada em 02/11/2026 04:17 UTC, fonte `8a239f76917946b7132971e4c2e7d4051047adc7`: selo CGU igual aos ensaios; API/44 arquivos conferidos; catálogo/aviso autenticados; Cálculo/head/taxonomia preservados. Os 17 registros de sessão e 17 de tentativa anteriores continuam presentes; outra conta criou uma prática/tentativa de Cálculo durante a janela. UI de primeiro acesso ainda aguarda binário de loja. Recibo sanitizado no caminho inventariado acima; PR sem merge.

Guard novo da main `a105f5ecb`: nove regressões acrescentadas em dois arquivos Jest para os cinco módulos backend alterados. SQL real de elegibilidade em PostgreSQL WASM, probe estrito e health com capability ausente/presente; 48 testes das duas suítes aprovados, guard `Resultado: tudo certo`. Apenas testes/docs após o deploy; nenhuma nova imagem ou alteração produtiva.

Main sincronizada apenas nos cinco metadados de a105f5ecb, sem merge do PR nem mudança de runtime. O gatilho Dependabot passou a incluir o novo workflow, preservando seus controles; regressão de workflows existente + duas suítes de prévia: 64 testes aprovados. Inventariados os dois arquivos da skill vindos da main, sem alterar a baseline legada da KB.
