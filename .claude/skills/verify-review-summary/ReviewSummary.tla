--------------------------- MODULE ReviewSummary ---------------------------
(* How a review summary travels from the service worker to the Reviews panel *)
(* in each browser tab. SKILL.md maps every action below to the source.      *)
EXTENDS Naturals, Sequences, TLC

CONSTANTS
  Tabs, Products,
  MaxVisits,               \* how many times a Reviews panel is opened in total
  Overlap,                 \* may a panel open while an earlier request is unfinished?
  Failures,                \* may a summary fail?
  Record,                  \* write down each step so replay.test.tsx can run it
  \* The design. All are TRUE in today's code.
  PerProductStore,         \* one store entry per product, not one for all tabs
  ProductInCacheKey,       \* cachingKey contains productId
  FailureStopsSpinner      \* a failure replaces the loading entry

VARIABLES
  store,       \* the worker's ReviewSummaryState: slot -> "loading", "error" or a product's reviews
  cache,       \* the worker's MemoryCache: key -> product whose reviews it holds
  page,        \* tab -> product whose page is open with the Reviews panel showing
  view,        \* tab -> that page's own copy of ReviewSummaryState
  wire,        \* tab -> store patches sent by the worker and not yet applied
  sent,        \* requests the worker has not picked up yet
  running,     \* requests waiting for the reviews service
  visits,
  lastAnswer,  \* product -> how the worker last answered for it (observer only)
  steps        \* the recorded steps, empty unless Record

vars == <<store, cache, page, view, wire, sent, running, visits, lastAnswer, steps>>

None == "none"
Slot(p) == IF PerProductStore THEN p ELSE "shared"
Key(p) == IF ProductInCacheKey THEN p ELSE "same key"
Slots == {Slot(p) : p \in Products}
Keys == {Key(p) : p \in Products}
EmptyStore == [s \in Slots |-> None]

Init ==
  /\ store = EmptyStore
  /\ cache = [k \in Keys |-> None]
  /\ page = [t \in Tabs |-> None]
  /\ view = [t \in Tabs |-> EmptyStore]
  /\ wire = [t \in Tabs |-> <<>>]
  /\ sent = {}
  /\ running = {}
  /\ visits = 0
  /\ lastAnswer = [p \in Products |-> None]
  /\ steps = <<>>

(* What Reviews.tsx renders for its own entry.                                *)
Shown(t) ==
  IF page[t] = None THEN "closed"
  ELSE LET entry == view[t][Slot(page[t])]
       IN IF entry = None THEN "blank" ELSE entry

Settled == sent = {} /\ running = {} /\ \A t \in Tabs : wire[t] = <<>>

(* Log reads next-state values, so it comes last in each action.              *)
Log(action, request, outcome, patches) ==
  steps' = IF Record
           THEN Append(steps, <<action, request.tab, request.product, request.id,
                                outcome, patches, TLCEval([t \in Tabs |-> Shown(t)'])>>)
           ELSE steps

---------------------------------------------------------------------------
(* Store writes. Each worker step makes at most one setEntry(), which always   *)
(* stores a new object, so the sync layer always broadcasts it as one patch.   *)

Set(state, patch) == [state EXCEPT ![patch.slot] = patch.value]

RECURSIVE ApplyAll(_, _)
ApplyAll(state, patches) ==
  IF patches = <<>> THEN state ELSE ApplyAll(Set(state, Head(patches)), Tail(patches))

(* Every tab with a connected page gets every patch, whoever asked.           *)
Broadcast(patches) ==
  /\ store' = ApplyAll(store, patches)
  /\ IF Record
     THEN /\ view' = [t \in Tabs |-> IF page[t] = None THEN view[t] ELSE ApplyAll(view[t], patches)]
          /\ wire' = wire
     ELSE /\ view' = view
          /\ wire' = [t \in Tabs |-> IF page[t] = None THEN wire[t] ELSE wire[t] \o patches]

---------------------------------------------------------------------------
MayOpen == visits < MaxVisits /\ (Overlap \/ Settled)

(* The shopper loads a product page in a tab and opens Reviews. The page       *)
(* starts from a snapshot of the worker's store, then sends its request.       *)
OpenPage(t, p) ==
  LET request == [id |-> visits + 1, tab |-> t, product |-> p]
  IN /\ MayOpen
     /\ page' = [page EXCEPT ![t] = p]
     /\ view' = [view EXCEPT ![t] = store]
     /\ wire' = [wire EXCEPT ![t] = <<>>]
     /\ sent' = sent \cup {request}
     /\ visits' = visits + 1
     /\ UNCHANGED <<store, cache, running, lastAnswer>>
     /\ Log("open", request, "", 0)

(* The shopper collapses the toolbar and opens Reviews again on the same page. *)
Reopen(t) ==
  LET request == [id |-> visits + 1, tab |-> t, product |-> page[t]]
  IN /\ MayOpen
     /\ page[t] # None
     /\ sent' = sent \cup {request}
     /\ visits' = visits + 1
     /\ UNCHANGED <<store, cache, page, view, wire, running, lastAnswer>>
     /\ Log("reopen", request, "", 0)

(* reviewsSummaryWorker up to its first await. A cache hit ends here.          *)
Start(r) ==
  LET hit == cache[Key(r.product)]
      patches == <<[slot |-> Slot(r.product), value |-> IF hit = None THEN "loading" ELSE hit]>>
  IN /\ r \in sent
     /\ sent' = sent \ {r}
     /\ running' = IF hit = None THEN running \cup {r} ELSE running
     /\ lastAnswer' = IF hit = None THEN lastAnswer ELSE [lastAnswer EXCEPT ![r.product] = "ok"]
     /\ Broadcast(patches)
     /\ UNCHANGED <<cache, page, visits>>
     /\ Log("start", r, "", Len(patches))

(* reviewsSummaryWorker after the service answers or throws.                   *)
Finish(r, outcome) ==
  LET patches == IF outcome = "ok" THEN <<[slot |-> Slot(r.product), value |-> r.product]>>
                 ELSE IF FailureStopsSpinner THEN <<[slot |-> Slot(r.product), value |-> "error"]>>
                 ELSE <<>>
  IN /\ r \in running
     /\ running' = running \ {r}
     /\ cache' = IF outcome = "ok" THEN [cache EXCEPT ![Key(r.product)] = r.product] ELSE cache
     /\ lastAnswer' = [lastAnswer EXCEPT ![r.product] = outcome]
     /\ Broadcast(patches)
     /\ UNCHANGED <<page, sent, visits>>
     /\ Log("finish", r, outcome, Len(patches))

(* A tab applies the next patch. Patches arrive in the order they were sent.   *)
Deliver(t) ==
  /\ wire[t] # <<>>
  /\ view' = [view EXCEPT ![t] = Set(view[t], Head(wire[t]))]
  /\ wire' = [wire EXCEPT ![t] = Tail(wire[t])]
  /\ UNCHANGED <<store, cache, page, sent, running, visits, lastAnswer, steps>>

Complete == Settled /\ visits = MaxVisits
Done == Complete /\ UNCHANGED vars

Outcomes == IF Failures THEN {"ok", "failed"} ELSE {"ok"}

(* A fixed set, so that TLC can name each step Start or Finish.               *)
Requests == [id : 1..MaxVisits, tab : Tabs, product : Products]

Next ==
  \/ \E t \in Tabs, p \in Products : OpenPage(t, p)
  \/ \E t \in Tabs : Reopen(t)
  \/ \E r \in Requests : Start(r)
  \/ \E r \in Requests, outcome \in Outcomes : Finish(r, outcome)
  \/ \E t \in Tabs : Deliver(t)
  \/ Done

Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
(* The rules. "Settled" means nothing is still on its way.                     *)

(* A panel never shows another product's reviews, not even for a moment.       *)
OwnReviews ==
  \A t \in Tabs : Shown(t) \in Products => Shown(t) = page[t]

(* A settled panel shows an error only if its product's latest answer failed.  *)
OwnError ==
  Settled => \A t \in Tabs : Shown(t) = "error" => lastAnswer[page[t]] = "failed"

(* A settled panel shows an answer, not a spinner or an empty panel.           *)
GetsAnswer ==
  Settled => \A t \in Tabs : Shown(t) \notin {"loading", "blank"}

(* The cache never answers a product with another product's reviews.           *)
CacheHonest ==
  \A p \in Products : cache[Key(p)] \in {None, p}

(* Not a rule. Prints each complete behaviour for replay.test.tsx.             *)
PrintBehaviour == Complete => PrintT(<<"BEHAVIOUR", steps>>)
=============================================================================
