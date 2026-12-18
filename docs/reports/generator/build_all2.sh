# Build every report with an earlier output as template (the SEP490 v2 templates are no longer on disk):
# pass 1 records the sub-headings the builder generates, pass 2 strips them from the template and builds.
export LUMI_TPL_FROM_OUTPUT=1
mkdir -p gen out tmpbuild
for p in "build_r1.py LumiGap_Report1_Project_Introduction R1" "build_r2.py LumiGap_Report2_Project_Management_Plan R2" "build_r3.py LumiGap_Report3_Software_Requirement_Specification R3" "build_r4.py LumiGap_Report4_Software_Design_Document R4" "build_r5.py LumiGap_Report5_Test_Documentation R5" "build_r6.py LumiGap_Report6_Software_User_Guides R6" "build_research.py LumiGap_Research_Component_Report RC" "build_r7.py LumiGap_Report7_Final_Project_Report R7"; do
  set -- $p
  rm -f gen/$3.json
  LUMI_GEN_OUT=gen/$3.json python -W ignore $1 "tmpbuild/$2.docx" 2>&1 | grep -v -i warn | tail -1 > /dev/null
  [ -f gen/$3.json ] || echo "[]" > gen/$3.json
  LUMI_STRIP_HEADS=gen/$3.json python -W ignore $1 "out/$2.docx" 2>&1 | grep -v -i warn | tail -1
done
