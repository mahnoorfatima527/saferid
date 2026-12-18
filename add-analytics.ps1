$snippet = @"
<script>
  window.va = window.va || function () { (window.va.q = window.va.q || []).push(arguments); };
</script>
<script defer src="/_vercel/insights/script.js"></script>
</head>
"@

Get-ChildItem *.html | ForEach-Object {
  $c = Get-Content $_.FullName -Raw
  if ($c -notmatch '_vercel/insights') {
    $c = $c -replace '</head>', $snippet
    Set-Content $_.FullName $c -NoNewline
    Write-Host "Done: $($_.Name)"
  } else {
    Write-Host "Already has it: $($_.Name)"
  }
}