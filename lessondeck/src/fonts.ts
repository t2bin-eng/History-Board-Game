// 글상자 글꼴 (v0.25, src/doc/boxFonts.ts): 앱에 넣어 인터넷 없이도 기기마다 같게. 모두 SIL Open Font License.
// 글자 묶음(unicode-range)마다 따로 된 파일이라 쓰는 글자의 묶음만 그때그때 불러온다.
import "@fontsource/nanum-myeongjo/400.css";
import "@fontsource/nanum-myeongjo/700.css";
import "@fontsource/yeon-sung/400.css";
import "@fontsource/jua/400.css";
import "@fontsource/black-han-sans/400.css";

// 화면 글꼴 (v0.76, SPEC 6장 "화면 꾸밈"): 메뉴·단추·대화창 글자 — Pretendard (SIL Open Font License 1.1, src/fonts/pretendard/LICENSE.txt).
// 글꼴 이름은 'Pretendard Variable' — 글상자 기본 글꼴("Pretendard", 기기 글꼴로 그려짐)과 이름이 달라 문서 모양은 바뀌지 않는다.
// 글자 묶음마다 따로 된 파일(92개)이라 화면에 쓰인 글자의 묶음만 불러온다.
import "./fonts/pretendard/pretendardvariable-dynamic-subset.css";
