# Portable evaluator archive backup
Source: d81d1acf8f3fdbea37102138bbb272f9050d993d
Tree: f9f2c2c45fda65fbeb9b40dc7e6e5f792e7419f9
Target: linux-amd64

The normal download is the complete ZIP in Actions artifact 16241172612, run 48213285424.
These five parts preserve the same playable inner ZIP. Put all files in this directory together.
Run sh REASSEMBLE.sh. It uses the standard shell, cat and sha256sum, verifies every part and the whole archive, and refuses to replace a different existing ZIP.

Reconstructed file: steelmoth-native-evaluator-linux-amd64.zip
Bytes: 34631156
SHA256: 219fc57eaa9fba878ef555bebfa3d8c3ce460ec1cf0e9b6289a256b50554c574

Extract the ZIP. Run steelmoth-evaluator.exe on Windows, or ./steelmoth-evaluator on Linux inside the extracted folder. A browser is required; Python, Node and Go are not required. The executable verifies its package, starts a read-only loopback server and opens the local evaluator. Explicit WebGL2 fallback remains available. Draft/HOLD remains until physical GPU qualification and owner acceptance.
