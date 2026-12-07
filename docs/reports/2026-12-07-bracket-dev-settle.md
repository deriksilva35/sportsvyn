# The Bracket · CFP - DEV settle run, round by round (7 Dec 2026, review item b)

Source: `lib/bracketGame/settleRounds.test.mjs` (part of the suite). DEV, season 2087. The 2026 committee field,
found by club name (DEV ids differ from PROD). All 11 games are matches rows, finalled one round at a time;
`settleBracket()` reads them as cfb-advance does and runs after each round.
Results (made up): R1 BYU, Texas, Texas Tech (beat 7 Miami), Tennessee · QF Georgia, Utah, Notre Dame,
Texas (beat 4 Wake Forest) · SF Georgia, Notre Dame (beat 2 Utah) · Title Georgia 31-24 Notre Dame (total 55, margin 7).

Brackets: A and B are right on every game except Miami in R1. C and D are right on every game except Utah in SF-23.
P picked R1 only and has no tiebreak. Z made no picks. The house is Chalk, Fade and Gut.
Tiebreaks: A 30-24 (total miss 1, margin miss 1) · B 35-28 (total miss 8, margin miss 0)
           C 30-25 (total miss 0, margin miss 2) · D 38-17 (total miss 0, margin miss 14)
- A beats B on TOTAL: B's exact margin does not count, because total comes first.
- C beats D on MARGIN: their total misses are equal.
- Z is scored 0 and never ranked. P is ranked. Before the title, tied brackets share a rank.

```
after first_round  (settled=false, ranked 8 of 9)
  C                pts  40  max-left 280  rank 1/8
  D                pts  40  max-left 280  rank 1/8
  A                pts  30  max-left 270  rank 3/8
  B                pts  30  max-left 270  rank 3/8
  house:The_Chalk  pts  30  max-left 270  rank 3/8
  P                pts  30  max-left  30  rank 3/8
  house:The_Fade   pts  10  max-left  30  rank 7/8
  house:The_Gut    pts   0  max-left  80  rank 8/8
  Z                pts   0  max-left   0  rank -
after quarterfinal  (settled=false, ranked 8 of 9)
  C                pts 120  max-left 280  rank 1/8
  D                pts 120  max-left 280  rank 1/8
  A                pts 110  max-left 270  rank 3/8
  B                pts 110  max-left 270  rank 3/8
  house:The_Chalk  pts  90  max-left 250  rank 5/8
  P                pts  30  max-left  30  rank 6/8
  house:The_Gut    pts  20  max-left  20  rank 7/8
  house:The_Fade   pts  10  max-left  10  rank 8/8
  Z                pts   0  max-left   0  rank -
after semifinal  (settled=false, ranked 8 of 9)
  A                pts 190  max-left 270  rank 1/8
  B                pts 190  max-left 270  rank 1/8
  C                pts 160  max-left 240  rank 3/8
  D                pts 160  max-left 240  rank 3/8
  house:The_Chalk  pts 130  max-left 210  rank 5/8
  P                pts  30  max-left  30  rank 6/8
  house:The_Gut    pts  20  max-left  20  rank 7/8
  house:The_Fade   pts  10  max-left  10  rank 8/8
  Z                pts   0  max-left   0  rank -
after final  (settled=true, ranked 8 of 9)
  A                pts 270  max-left 270  rank 1/8
  B                pts 270  max-left 270  rank 2/8
  C                pts 240  max-left 240  rank 3/8
  D                pts 240  max-left 240  rank 4/8
  house:The_Chalk  pts 210  max-left 210  rank 5/8
  P                pts  30  max-left  30  rank 6/8
  house:The_Gut    pts  20  max-left  20  rank 7/8
  house:The_Fade   pts  10  max-left  10  rank 8/8
  Z                pts   0  max-left   0  rank -
```

Teardown: after() deletes the contest (entries cascade), the 11 matches and the 6 users, then asserts 0 remain.
