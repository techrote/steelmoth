# Portable evaluator archive backup
Source: d81d1acf8f3fdbea37102138bbb272f9050d993d
Tree: f9f2c2c45fda65fbeb9b40dc7e6e5f792e7419f9
Target: windows-amd64

The normal download is the complete ZIP in Actions artifact 16242727020, run 48213285424.
These five parts preserve the same playable inner ZIP. Put all files in this directory together.
Double-click REASSEMBLE.cmd, or run it in Command Prompt. It uses the Windows-provided PowerShell/.NET file APIs and SHA256 check, verifies every part and the whole archive, and refuses to replace a different existing ZIP. It does not change PowerShell execution policy.

Reconstructed file: steelmoth-native-evaluator-windows-amd64.zip
Bytes: 34690488
SHA256: 4fe9bc5c1d223c93959c3b4f1645019f0dd672dc5a522951c321c22ed3906826

Extract the ZIP. Run steelmoth-evaluator.exe on Windows, or ./steelmoth-evaluator on Linux inside the extracted folder. A browser is required; Python, Node and Go are not required. The executable verifies its package, starts a read-only loopback server and opens the local evaluator. Explicit WebGL2 fallback remains available. Draft/HOLD remains until physical GPU qualification and owner acceptance.
