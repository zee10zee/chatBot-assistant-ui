import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { MessageCircleIcon } from "lucide-react";
import { Thread } from "@/components/thread.aui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function AssistantModal() {
  const runtime = useChatRuntime();

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Dialog>
        <DialogTrigger
          render={
            <Button type="button" variant="outline" className="gap-2">
              <MessageCircleIcon className="size-4" aria-hidden="true" />
              Ask assistant
            </Button>
          }
        />
        <DialogContent className="flex h-[min(85dvh,48rem)] w-[calc(100%-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="sr-only">
            <DialogTitle>Assistant chat</DialogTitle>
            <DialogDescription>
              Ask a question and receive a streamed response.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1">
            <Thread />
          </div>
        </DialogContent>
      </Dialog>
    </AssistantRuntimeProvider>
  );
}
