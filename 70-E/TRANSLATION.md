# 70-E: working translation protocol

A reading is an interpretative synthesis of a literary work. It should retain the specificity of the source and remain intelligible when read in sequence, while exposing relations dispersed across the narrative.

## Root and relative closure

A reading root is the entry point of a relatively autonomous articulation. It addresses a locally determinate problem and reaches a provisional conclusion. A change of problem, situation, viewpoint or epistemic status can warrant a new root. A root may contain one complete sentence or a small group of locally interdependent sentences. Root order determines the linear reading; each root begins a paragraph. A chapter can emerge as a neighborhood of interrelated roots.

Grammatical autonomy is independent of whether a module has incoming references. A sentence may be referenced in several other statements and retain its own place in the reading. Use the canonical Conjunction template for a genuinely conjunctive statement. Legacy instance-specific sentence group templates remain supported for imported compositions, but are not used in new samples.

## One connection model

Every arrow is a reference through a placeholder (`slots[].refs`). A linked constituent either expands as a phrase or clause, or supplies a concise linguistic reference to its independent statement. The target's grammatical behavior and the receiving position determine which happens. The graph and the reading share the same connections. There is no separate diagram-only relation.

Sentence-forming units by default: Type, Universe, Constant, Empty type, Inductive type, Dependent type, Equality, Negation, Implication, Equivalence, the quantifiers, Axiom, Definition, Hypothesis, Theorem, Proof, Counterexample, Contradiction, Decidability, Independence, Constructor, Pattern matching, Recursion, Induction, State transition and Invariant. These retain a full articulation in the reading even when referred to in another module, except when articulated in full within a local sentence group.

Flexible units include Term, Subtype, Proposition, Predicate, Relation, Structure, Function, Composition, Variable, Conjunction, Disjunction and custom units. Use the `Ref` control to supply a concise reference phrase and make a flexible statement autonomous when needed; clear it to restore the default behavior. Sentence-forming units use an editable `reference` phrase or a descriptive fallback. Use the Expression helper (in the Ontological vocabulary) for ordinary linguistic constituents that do not assert a logical relation. Reserve Expression modules for genuinely reusable phrases or meaningful autonomous linguistic constituents. Do not create a separate Expression merely to hold one logical module’s slot text. A placeholder can contain editable literal fragments interspersed with references; its words remain visible within the logical module. A Term, by contrast, must express an instance of a kind. Legacy phrase-forming Terms remain supported for imports.

A reference should be specific enough to identify the relevant statement in context and fit the grammar of the receiving slot. A shared phrase should represent the same entity or determination in each context. Use the same module where that identity matters. Consecutive roots have automatically derived visible arrows from the reading order. Never store additional semantic links solely to indicate succession. Recurrence should introduce a meaningful difference; a cycle among autonomous statements does not require infinitely repeated sentences. Genuine phrase-level recursion remains possible with a recursive return phrase.

## Choosing units

| Category | Selection criterion |
|---|---|
| Ontological | Establish a kind, instance, constituent domain or conditions for the availability of a kind. A Term explicitly expresses membership in a kind; use Expression for a recurring referent without such a claim. Expression is a built-in ontological constituent, not an assertion of type membership. |
| Relational | Articulate a specific dependency, interaction, composition or operation. Predicate is appropriate for a relation that cannot usefully be specified further. |
| Propositional | Assert, negate, conjoin or condition statements. The canonical Proposition `The proposition that ().` is completed as a sentence when articulated autonomously. |
| Epistemological | Situate a claim in a speaker's interpretation, a definition, available evidence or its limits. Reserve theorem, proof and independence for claims with the appropriate epistemic status. |
| Transformational | Specify an actual or possible change of state, a construction or a relation preserved through change. Distinguish experienced events from speculative possibilities. |

Use the most apt unit rather than balancing numerical quotas. Keep the structural language of the logical unit visible outside its slots. A Relation must specify its participants and relational operation; a State transition must retain its condition, initial state and resulting state; a Proposition must remain recognizably propositional. Never replace a logical template with an arbitrary prose fragment and retain its original category label. Use the exact canonical template of the selected unit. If its wording would change the meaning, select a more appropriate unit and keep the source content in its slots. If a slot contains several literal and referenced constituents, compose them inside the slot itself rather than altering the logical template or creating a single-use Expression wrapper. A generic dependency is not necessarily a dependent type. Uncertainty due to missing empirical evidence is not formal independence.

## Literary scale

- Module: an articulated determination.
- Root: a relatively autonomous local system of statements.
- Character: a persistent, changing configuration of relations across roots. No exclusive character container is necessary. A person, institution, organism or material process may be implicated in several configurations at once.
- Chapter: a neighborhood that may emerge from local concentrations of relations.
- Narrative: temporal traversal and transformation of the relational map. The graph represents simultaneous availability; the reading gives a sequential articulation.

## Editorial checks

Read the generated prose. End sentences and paragraphs, vary constructions according to their function, preserve the scope of negation and uncertainty, and avoid repetitive connectors. Aim for relatively short paragraphs (often around 30–100 words, with shorter ones when sufficient) and shallow grammatical embeddings. Repetition should do new literary work. Do not treat fewer roots, greater node counts, or more repeated expansion as intrinsic evidence of complexity.

The five library readings are fresh, selective interpretations constructed directly from the source material using canonical vocabulary templates. Prefer the author’s wording wherever the grammatical slot and epistemic scope permit it. Do not equate exact quotation of a phrase with fidelity to the meaning of its original passage. Retain the source’s uncertainty and distinguish narratorial assertions from a character’s interpretation. The readings are not comprehensive transcriptions. Shared expressions must have more than one meaningful use, and named definitions can themselves supply concise references in other statements.

The optional `reference` string is stored on a module in version-3 JSON. Existing version-3 files with `relations` are migrated on load into ordinary reference slots using an explicit “Compare with” sentence; these inherited phrases are deliberately generic and should be edited if reused for publication. Older compositions without diagram-only links continue to load. Source metadata remains with each composition. Arrange places local grammatical branches in a continuous field. Consecutive roots influence spatial proximity, shared references draw their participants together, and rectangular collision avoidance preserves the legibility of individual modules. Consecutive reading roots are joined by ordinary visible arrows, derived from their reading order. They are lateral neighbors in navigation; no additional connections are stored in JSON. Arrange never changes the reading order. Manually positioned nodes retain their positions until Arrange is invoked.

A slot containing inline references stores `refs` and an optional `segments` array of literal strings, with exactly one more segment than references. The strings are interleaved with their referenced modules in order, preserving punctuation and spaces. Ordinary string slots and the earlier `{refs, text, textAt, join}` fields are still supported. These segments are part of the one grammatical connection model; they are not additional graph edges.

## Source wording pass

For a new reading, construct the modules and relations from the source rather than inheriting the earlier graph. Prefer source diction and contiguous source phrases where they fit a slot. Retain the adaptation where the original syntax, narrative viewpoint or ambiguity cannot be preserved by a literal substitution. The samples remain selective interpretative readings rather than verbatim editions.

## Scope of a template

Fixed template text expresses the logical operation and its grammatical framing. Independent narrative statements belong in editable inputs of their own logical modules. Do not append them as fixed prose after an operator’s final placeholder. Every module in a new sample must match the name, category, template, and slot arity of its built-in vocabulary entry exactly. Any additional narrative statement requires an editable input or its own appropriately selected module. References in the diagram preview the articulated phrase or statement, retaining operators such as negation.

## Arrangement refinement

Newly arranged roots retain the organic sequence and ordinary sequential arrows. Non-root modules initialize near their actual neighbors; the initial-position tether now decays to zero, with stronger attraction for low-degree nodes, more relaxation iterations and final rectangular collision avoidance. No topology or reading order changes during arrangement.

## Lateral navigation and novel expansions

Lateral lists every other reading root from any selected module. Previous and Next identify immediate neighbors in reading order. Sibling identifies modules with a shared parent, including reading roots with that relationship. A jump to a reading root opens its full reading occurrence.

The three expanded novel files include an EPUB edition and chapter locations for the added passages in their source metadata. Quoted fragments retain the source wording. The surrounding editable text identifies the speaker or narrative context and connects the passage to the existing reading. The library stores the positions generated by Arrange.
