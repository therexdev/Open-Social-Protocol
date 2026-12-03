import { System, Protobuf, authority } from "@koinos/sdk-as";
import { chat_groups } from "./proto/chat_groups";

export class Chat_groups {
  set_identity_contract(
    args: chat_groups.set_identity_contract_arguments
  ): chat_groups.set_identity_contract_result {
    // const address = args.address;

    // YOUR CODE HERE

    const res = new chat_groups.set_identity_contract_result();

    return res;
  }

  get_status(
    args: chat_groups.get_status_arguments
  ): chat_groups.get_status_result {
    // YOUR CODE HERE

    const res = new chat_groups.get_status_result();
    // res.version = ;
    // res.identity = ;

    return res;
  }

  apply(args: chat_groups.apply_arguments): chat_groups.apply_result {
    // const statement = args.statement;
    // const signature = args.signature;
    // const admission_signature = args.admission_signature;

    // YOUR CODE HERE

    const res = new chat_groups.apply_result();
    // res.value = ;

    return res;
  }

  get_group(
    args: chat_groups.get_group_arguments
  ): chat_groups.get_group_result {
    // const id = args.id;

    // YOUR CODE HERE

    const res = new chat_groups.get_group_result();
    // res.value = ;

    return res;
  }
}
