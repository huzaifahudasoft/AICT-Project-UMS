import { Health } from './health';
import LoginPage from './login/page';

export default function Home() {
  return (
    <>
      <LoginPage searchParams={Promise.resolve({})} />
      <Health />
    </>
  );
}
