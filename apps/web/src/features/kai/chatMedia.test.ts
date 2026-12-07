import {expect,it} from "vitest";
import {imageIntent,promptImageSize} from "./chatMedia";
it("recognizes requests to create images while leaving discussion about images in text chat",()=>{
 for(const prompt of ["Create a picture of a lake","Draw a robot","A cartoon of a kitten","Make an image in landscape"])expect(imageIntent(prompt)).toBe(true);
 expect(imageIntent("Explain image compression")).toBe(false);expect(imageIntent("How do cartoons work?")).toBe(false);
 expect(imageIntent("Change the sky",true)).toBe(true);
});
it("maps square, long, landscape and high definition requests to the available image sizes",()=>{
 expect(promptImageSize("A cat")).toBe("1024x1024");expect(promptImageSize("A long picture")).toBe("1024x1536");expect(promptImageSize("landscape high def")).toBe("3072x2048");expect(promptImageSize("portrait HD")).toBe("2048x3072");expect(promptImageSize("high resolution square")).toBe("2048x2048");
});
