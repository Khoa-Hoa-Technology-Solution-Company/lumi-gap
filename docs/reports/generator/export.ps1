param([string]$Docx, [string]$Pdf)
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
    $doc = $word.Documents.Open($Docx, $false, $false)
    foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
    $doc.Fields.Update() | Out-Null
    $doc.Save()
    # 17 = wdExportFormatPDF; DocStructureTags off (Word hangs on large docs otherwise)
    $doc.ExportAsFixedFormat($Pdf, 17, $false, 0, 0, 1, 1, 0, $true, $true, 0, $false, $true, $false)
    $pages = $doc.ComputeStatistics(2)
    $doc.Close($false)
    Write-Output "pages=$pages"
} finally {
    $word.Quit()
}
