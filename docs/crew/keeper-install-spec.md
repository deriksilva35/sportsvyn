# Data Keeper keeper checkout: install spec + drift spec

dk-keeper-pin, 4 Dec 2026. Read by the CrewOS install card and crew-provision's drift line. The
install TARGET is the #148 merge `42fef49490bc3f265269b3ae0cd79dc304c31e05`; the hashes below are that
commit's files. When crew/ changes again, this file is regenerated in the same PR as the new target.

```text
pr: 148  head: bbd16fd5a8e5c618804acad2ca67619517d52453  merge: 42fef49490bc3f265269b3ae0cd79dc304c31e05
host: sportsvyn-droplet (considered-cc)  user: crew-sportsvyn  home: /home/crew-sportsvyn

## INSTALL (in this order: checkout + pin BEFORE crew/lib, or the new keeper exits 2)
1 checkout  path=/home/crew-sportsvyn/crew/worktrees/sportsvyn-keeper
            git -C ~/crew/worktrees/sportsvyn-main fetch -q origin main
            git -C ~/crew/worktrees/sportsvyn-main worktree add --detach ~/crew/worktrees/sportsvyn-keeper 42fef49490bc3f265269b3ae0cd79dc304c31e05
            (later moves: git -C ~/crew/worktrees/sportsvyn-keeper checkout -q --detach <sha>)
2 deps      cd ~/crew/worktrees/sportsvyn-keeper && npx --yes npm@11.19.0 ci --no-audit --no-fund
3 pin       file=/home/crew-sportsvyn/crew/keeper.pin content="42fef49490bc3f265269b3ae0cd79dc304c31e05\n" (41 bytes) mode=0644 owner=crew-sportsvyn:crew-sportsvyn
            write keeper.pin.new, chmod 0644, mv -f keeper.pin.new keeper.pin
4 sha check test "$(git -C ~/crew/worktrees/sportsvyn-keeper rev-parse HEAD)" = "$(cat ~/crew/keeper.pin)" -> PIN-OK
5 copy      from ~/crew/worktrees/sportsvyn-keeper/crew/{bin,lib}/<f> to ~/crew/{bin,lib}/<f>; *.test.mjs NOT copied
            keep each existing file's mode (new files: bin 0750, lib 0640); sha256 of each (must match after copy):
            eb78ce89b82fadf58e0abb2d066fbc68794288a94a6747e91c1716e21e2f3da4  ~/crew/bin/app-errors
            f122bbcc1526bfcfe8c38b3096c760274712d3078932bc1263ff7f1da751e657  ~/crew/bin/board-state
            c5b7b73808b017eb2b32bd17f4d5fc35c996795966a7b93f6b1d7538dd8f4c03  ~/crew/bin/cfp-locks
            7abd674797086ba5f0caf480e4b064128d7ed8bb4e1af9d148820bc0133d55f2  ~/crew/bin/cfp-status
            2f2a2d16428b1c3f521c06e6563732bcd19f2f64235aac0d659a987572051355  ~/crew/bin/cost-watch
            8ff9c4f418197863f66a8e4a7363e5460d3c047807794ada6455503697962a7d  ~/crew/bin/data-keeper
            7d0678ef1b674b841086e794a171674ce28fbe749e75871732aeb45b017cfe30  ~/crew/bin/dispatch
            59597f5c5505277e66cc8f5c9fb74e3e1d7ec3d67f8d20cef5728f6538c8c0b8  ~/crew/bin/game-watch
            042ea304e1e2a419f2985dada5f4da0fa8dd442ef199a6efc1baf668ae29f207  ~/crew/bin/latest-deploy
            00b7892788b2375776d80b09d4963b164e924af5530a914979723f3900369d63  ~/crew/bin/lobby-probe
            addf2ad1cd30bf154b651ae6eaaea5a882a5e73444095a82b5dba39fe905dd30  ~/crew/bin/provider-health
            d3dfc0352ea1ae38e8cb87532e5907c52ddb68b7bed4e865a4eb8c5a58c5095d  ~/crew/bin/retention-status
            bcc94284329ae5d3eac4daeeab5662fe5bd01ab61790b9e73916d0463207a6e6  ~/crew/bin/vercel-errors
            9b2f69ebf45ee38b0b50c106f59b826531907bb067aa4aa6fe51fb2c8f14732c  ~/crew/lib/appErrors.mjs
            f14af5b6fe83ec7675676a53d36aac05c3127629ddd632e75e90130082fdd7e8  ~/crew/lib/bdlProbe.mjs
            5a57741f8931a07ae38f441d84026513d177e99920bf71cd754542612cfcb7d7  ~/crew/lib/boardState.mjs
            d1423cc699e9c633a0079253244262f59e2f0d6a2bb02d74d382508f094a3ed8  ~/crew/lib/cfpLocks.mjs
            ceca44f4e6ffe703ea1fc5eece07423f79ab1be4fc157f889cf7b088c554cf43  ~/crew/lib/cfpRound.mjs
            2e990d38fe133581d40ff041a6b0543bb222d4ff134d78c7ee2df6343d4f9ed7  ~/crew/lib/cfpStatus.mjs
            bb03b0f86e8349be8648b6648eed82470c37b261fa6eef57dfa0c26e6844e804  ~/crew/lib/cli.mjs
            5fc131d442dd8df4a11651afe1bea753698e76294394a84ce85227141b0ddcd2  ~/crew/lib/common.mjs
            041a797ff55d90fe8f2489c645633015ed822fbd33d06cfb7a5b61e4212e1288  ~/crew/lib/costWatch.mjs
            43c0207cbb88643b52663c87423672ccba52963c55d1b937c0b5a4d7297d3cc4  ~/crew/lib/dataKeeper.mjs
            3e1b6f7d46eeba8ef9fad9cfa820f36f32638be0532ddc1df508b2103d23ef5a  ~/crew/lib/db.mjs
            5046527e45cae6ce7d33fe94d5ef577752bcc4972ba76fb34b267fa629a9e21d  ~/crew/lib/footballAvailability.mjs
            6bbe400665c6e58c4a3e772382d8988bc6d676317ca4c292aea187be225b517f  ~/crew/lib/gameWatch.mjs
            bb55b9c6c0a8e29eed72859e2a3007674afcc6469ecc2d8fb6444fc966462be4  ~/crew/lib/latestDeploy.mjs
            e7cd9991efd8c115e3436ed3ce824e1e4cee7fdcfcc1f0f01322fef25b929c3e  ~/crew/lib/lobbyProbe.mjs
            b1891e5c40fbac4dec4fade491d7e221750f96a279a36e4436b9eb08b63082c1  ~/crew/lib/providerHealth.mjs
            d0e1dc0c5d8cee7877f6f69aeea69956abf6774c71b377d369c3984251dc1b20  ~/crew/lib/retentionStatus.mjs
            a563df8c59128656c7d51bb13dfd3c89c4e07e64a0ae63b9dd2583d278009daf  ~/crew/lib/vercel.mjs
            273b063bf4379089f4cb201233748d04ce2de903e6db0df51848149a88bea40f  ~/crew/lib/vercelErrors.mjs
6 SOUL      CHANGED: v1.5.5. Install crew/agents/data-keeper/SOUL.md @ 42fef49490bc3f265269b3ae0cd79dc304c31e05 to
            /home/crew/crew/agents/sportsvyn-data-keeper/SOUL.md on crewos-droplet
            sha256 2000d722f35d34f9680c5dda04b6c1f72dfc60ed54d85bfa69864457278331c9 (supersedes v1.5.4 b77e091f...)
            soul_refs.data_keeper = 42fef49490bc3f265269b3ae0cd79dc304c31e05
7 post-install check (as crew-sportsvyn, on sportsvyn-droplet):
            cd ~/crew && ~/crew/bin/data-keeper; echo "exit=$?"
            expect (cfbd.token present): last line before exit matches
              ^SUMMARY data-keeper status=ok job=team-colours-recheck .* would_change=0 .* failed=0 blocked=0$   and exit=0
            expect (no cfbd.token): a line 'skipped: team-colours recheck (not checked - CFBD_API_KEY is not set ...)', exit=0
            a FAIL looks like: 'SUMMARY data-keeper status=error reason=not_found:keeper-pin' (or :keeper-checkout), exit=2

## DRIFT (crew-provision; three checks, one line each)
D1 keeper-pin    compare: git -C ~/crew/worktrees/sportsvyn-keeper rev-parse HEAD  vs  ~/crew/keeper.pin (trimmed)
                 OK:    keeper-pin OK <pin12>
                 DRIFT: keeper-pin DRIFT head=<head12|missing> pin=<pin12|missing|invalid>
D2 keeper-files  compare: sha256 of each file in the step-5 list (32 files: 13 crew/bin + 19 crew/lib) vs the listed sha256
                 OK:    keeper-files OK 32/32 @<pin12>
                 DRIFT: keeper-files DRIFT <n>/32 first=<path> want=<sha12> have=<sha12|missing>
                 (the list is the pin's: regenerate it from the keeper checkout at each install -
                  sha256sum of crew/bin/* and crew/lib/*.mjs minus *.test.mjs at the pin)
D3 keeper-soul   compare: sha256 /home/crew/crew/agents/sportsvyn-data-keeper/SOUL.md vs
                          sha256 of crew/agents/data-keeper/SOUL.md at soul_refs.data_keeper
                 OK:    keeper-soul OK v1.5.5 <sha12> @<ref12>
                 DRIFT: keeper-soul DRIFT have=<sha12|missing> want=<sha12> ref=<ref12>
```
