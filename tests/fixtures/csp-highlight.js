// Shadow DOM を作るスクリプト（CSP のテストなので、インラインではなく外部ファイルにしている）
const root = document.getElementById("host").attachShadow({ mode: "open" });
const p = document.createElement("p");
p.id = "shadow";
p.textContent = "鷗";
root.append(p);
