# Brief: add-hello

Goal:        Add the requested text file to the repository working tree.
Type:        feature
Deliverable: scratch/hello.txt
Exit test:   `node -e "const fs=require('fs');if(fs.readFileSync('scratch/hello.txt','utf8')!=='hello factory\n')process.exit(1)"`
Level:       L1
Delegation:  readers+writers
Tier:        T1 cheap
Budget:      10 tool calls; one retry per gate
Constraints: Do not commit, push, publish, or modify unrelated files.

## Source

none
