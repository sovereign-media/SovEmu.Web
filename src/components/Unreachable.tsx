// What Home shows when the server could not be reached, as the Android app's `Unreachable`: why,
// and the two ways on. Sign out needs nothing from the server, so it is always offered.
import { LogOut } from "lucide-react";
import { signOut } from "../lib/auth";
import { Button } from "./ui/button";

type Props = { message: string; onRetry: () => void };

export function Unreachable({ message, onRetry }: Props) {
  return (
    <div role="alert" className="grid min-h-dvh place-items-center p-8">
      <div className="grid max-w-[480px] justify-items-center gap-3 text-center">
        <h1 className="text-[22px] font-bold text-white">Can't reach the server</h1>
        <p className="text-[15px] text-slate-300">{location.host}</p>
        <p className="text-sm text-red-300">{message}</p>
        <p className="text-sm text-slate-400">Try again, or sign out to sign in to another server.</p>
        <div className="flex gap-3 pt-2">
          <Button autoFocus onClick={onRetry}>
            Try again
          </Button>
          <Button variant="outline" onClick={() => void signOut()}>
            <LogOut /> Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
