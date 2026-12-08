# Brief: add the missing question classes

Goal:        an unattended run can route a request and finish it, without a
             person answering a question
Type:        feature
Deliverable: six skills, one route table, one validator check
Exit test:   node scripts/check-skills.mjs passes, and each new skill passes a
             cold run against a fixture
Level:       L1
Delegation:  readers+writers
Tier:        T2 standard
Budget:      60 tool calls, two retries per gate
Constraints: no push; existing skills change only to link the new ones
