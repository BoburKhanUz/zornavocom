const { configure } = require('@testing-library/react-native');

// `findBy*` / `waitFor` standart bo'yicha atigi 1 s kutadi. Komponentlar birinchi renderda dangasa yuklanadi va CI'da
// CPU band bo'lsa element keyinroq chiqadi. Element chiqsa kutish darhol tugaydi, faqat chegara kengroq.
configure({ asyncUtilTimeout: 10000 });
